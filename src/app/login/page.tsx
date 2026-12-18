'use client';

import { useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { Button, inputClass, labelClass } from '@/components/ui/Button';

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
    <main className="canvas-dots flex min-h-screen items-center justify-center bg-canvas p-5">
      <form
        onSubmit={submit}
        className="ds-card pane-enter w-full max-w-sm p-6 shadow-[var(--shadow-lg)] sm:p-7"
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary-strong text-white shadow-sm ring-1 ring-black/5">
          <NotebookPen className="h-5 w-5" aria-hidden />
        </span>
        <h1 className="mt-4 text-lg font-extrabold tracking-tight text-ink">ورود به نگار</h1>
        <p className="mt-1 text-[12.5px] leading-6 text-muted">Enter the workspace password to continue.</p>
        <label className="mt-5 block" htmlFor="login-password">
          <span className={labelClass}>رمز عبور / Password</span>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={inputClass}
          />
        </label>
        {error ? <p className="banner-danger mt-3 rounded-xl px-3 py-2 text-xs leading-6">{error}</p> : null}
        <Button type="submit" variant="primary" className="mt-5 w-full" disabled={busy || !password} loading={busy}>
          {busy ? null : 'ورود / Sign in'}
        </Button>
      </form>
    </main>
  );
}
