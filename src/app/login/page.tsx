'use client';

import { useState } from 'react';

export default function LoginPage() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        setError('رمز عبور درست نیست. / Incorrect password.');
        return;
      }
      const params = new URLSearchParams(window.location.search);
      let destination = '/';
      try {
        const target = new URL(params.get('next') ?? '/', window.location.origin);
        if (target.origin === window.location.origin && target.pathname !== '/login') {
          destination = `${target.pathname}${target.search}${target.hash}`;
        }
      } catch {
        destination = '/';
      }
      window.location.href = destination;
    } catch {
      setError('ارتباط با سرور برقرار نشد. / Could not reach the server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-sm"
      >
        <h1 className="text-lg font-bold text-ink">ورود به نگار</h1>
        <p className="mt-1 text-xs leading-6 text-muted">Enter the workspace password to continue.</p>
        <label className="mt-4 block text-xs font-medium text-ink" htmlFor="login-password">
          رمز عبور / Password
        </label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="mt-1.5 w-full rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
        />
        {error ? <p className="mt-2 text-xs leading-6 text-danger">{error}</p> : null}
        <button
          type="submit"
          disabled={busy || !password}
          className="mt-4 w-full rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-white transition hover:bg-primary-strong disabled:opacity-50"
        >
          {busy ? '…' : 'ورود / Sign in'}
        </button>
      </form>
    </main>
  );
}
