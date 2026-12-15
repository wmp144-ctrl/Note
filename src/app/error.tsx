'use client';

import { useEffect } from 'react';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[app] page error:', error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-xl font-black text-danger">
          !
        </div>
        <h1 className="mt-4 text-base font-bold text-ink">بارگذاری برنامه ناموفق بود / Could not load the app</h1>
        <p className="mt-2 text-[13px] leading-7 text-muted">
          اتصال پایگاه داده و اجرای مهاجرت‌ها را بررسی کنید، سپس دوباره تلاش کنید.
          <br />
          Check the database connection and migrations, then try again.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-5 inline-flex h-9 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-white transition hover:bg-primary-strong"
        >
          تلاش دوباره / Try again
        </button>
      </div>
    </div>
  );
}
