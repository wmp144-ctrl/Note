import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AppError } from './errors';
import { logError } from './logger';

export function ok<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(error: unknown) {
  if (error instanceof AppError) {
    if (error.status >= 500) {
      logError('api', error, { code: error.code });
    }
    return NextResponse.json(
      { error: { code: error.code, message: error.message, details: error.details } },
      { status: error.status },
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request data',
          details: error.flatten(),
        },
      },
      { status: 422 },
    );
  }
  logError('api', error);
  return NextResponse.json(
    { error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } },
    { status: 500 },
  );
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Rejects cross-origin state-changing requests. This is the route-level second line of
 * defence; src/proxy.ts already checks every mutating /api request before routing.
 */
export function assertSameOrigin(request: Request): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;
  const origin = request.headers.get('origin');
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new AppError('CROSS_ORIGIN_REQUEST', 'Cross-origin requests are not allowed', 403);
    }
    const hosts = new Set<string>();
    for (const header of ['host', 'x-forwarded-host']) {
      const value = request.headers.get(header);
      if (!value) continue;
      for (const part of value.split(',')) {
        const host = part.trim();
        if (host) hosts.add(host);
      }
    }
    try {
      hosts.add(new URL(request.url).host);
    } catch {
      // ignore malformed request URLs
    }
    if (!originHost || !hosts.has(originHost)) {
      throw new AppError('CROSS_ORIGIN_REQUEST', 'Cross-origin requests are not allowed', 403);
    }
  }
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
    throw new AppError('CROSS_ORIGIN_REQUEST', 'Cross-origin requests are not allowed', 403);
  }
}

const MAX_JSON_BYTES = 300 * 1024 * 1024;

export async function readJson(request: Request): Promise<unknown> {
  assertSameOrigin(request);
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(contentType)) {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Request body must be JSON', 415);
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new AppError('INVALID_JSON', 'Request body must be valid JSON', 400);
  }
  if (text.length > MAX_JSON_BYTES) {
    throw new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large', 413);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError('INVALID_JSON', 'Request body must be valid JSON', 400);
  }
}

/** Runs a route handler and converts domain/Zod errors into API error responses. */
export async function handleApi(handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    return fail(error);
  }
}

export type RouteContext<TParams extends Record<string, string>> = {
  params: Promise<TParams>;
};
