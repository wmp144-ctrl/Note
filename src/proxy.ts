import { NextRequest, NextResponse } from 'next/server';

const PUBLIC_PATHS = new Set(['/login', '/api/auth/login', '/api/health', '/favicon.ico']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const SESSION_COOKIE = 'negar_session';

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64(bytes);
}

function buildCsp(nonce: string, dev: boolean): string {
  const scriptSrc = dev
    ? "'self' 'unsafe-inline' 'unsafe-eval'"
    : `'self' 'nonce-${nonce}' 'strict-dynamic'`;
  return [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${scriptSrc}`,
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verifies `${expiresAtMs}.${hmacSha256(password, expiresAtMs)}`. */
async function validSession(token: string, password: string): Promise<boolean> {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return false;
  const expires = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!/^\d+$/.test(expires) || Number(expires) < Date.now()) return false;
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const digest = toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(expires)));
    return constantTimeEqual(digest, signature);
  } catch {
    return false;
  }
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      return false;
    }
    const hosts = new Set<string>();
    for (const header of ['host', 'x-forwarded-host']) {
      const value = request.headers.get(header);
      if (value) {
        for (const part of value.split(',')) {
          const host = part.trim();
          if (host) hosts.add(host);
        }
      }
    }
    try {
      hosts.add(request.nextUrl.host);
    } catch {
      // ignore
    }
    if (!originHost || !hosts.has(originHost)) return false;
  }
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') return false;
  return true;
}

function unauthorizedApi() {
  return NextResponse.json(
    { error: { code: 'UNAUTHORIZED', message: 'Authentication is required' } },
    { status: 401 },
  );
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isApi = pathname.startsWith('/api');

  // CSRF protection: state-changing API requests must come from the same origin.
  if (isApi && !SAFE_METHODS.has(request.method.toUpperCase()) && !sameOrigin(request)) {
    return NextResponse.json(
      { error: { code: 'CROSS_ORIGIN_REQUEST', message: 'Cross-origin requests are not allowed' } },
      { status: 403 },
    );
  }

  // Optional single-user password gate. When NEGAR_PASSWORD is unset the app stays open
  // (local single-user mode); when set, every page and API needs a signed session cookie.
  const password = process.env.NEGAR_PASSWORD;
  if (password && !PUBLIC_PATHS.has(pathname)) {
    const token = request.cookies.get(SESSION_COOKIE)?.value ?? '';
    const ok = token ? await validSession(token, password) : false;
    if (!ok) {
      if (isApi) return unauthorizedApi();
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.search = '';
      loginUrl.searchParams.set('next', `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  // Pages get a per-request CSP nonce; Next.js attaches it to its inline scripts.
  const dev = process.env.NODE_ENV !== 'production';
  const nonce = makeNonce();
  const csp = buildCsp(nonce, dev);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  if (!dev) requestHeaders.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (!isApi) response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)'],
};
