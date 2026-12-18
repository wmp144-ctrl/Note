'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-screen bg-[#f6f7f9] font-sans text-[#111827] antialiased">
        <div className="flex min-h-dvh items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-[#e5e7eb] bg-white p-6 text-center shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fef2f2] text-xl font-black text-[#b91c1c]">
              !
            </div>
            <h1 className="mt-4 text-base font-bold">خطای پیش‌بینی‌نشده / Unexpected error</h1>
            <p className="mt-2 text-[13px] leading-7 text-[#6b7280]">
              صفحه را بازخوانی کنید. اگر مشکل ادامه داشت، اتصال پایگاه داده را بررسی کنید.
              <br />
              Reload the page. If the problem continues, check the database connection.
            </p>
            {error.digest ? (
              <p className="mt-2 text-[12.5px] text-[#9ca3af]" dir="ltr">
                {error.digest}
              </p>
            ) : null}
            <button
              type="button"
              onClick={reset}
              className="mt-5 inline-flex h-9 items-center justify-center rounded-xl bg-[#0f766e] px-4 text-sm font-medium text-white transition hover:bg-[#115e59]"
            >
              تلاش دوباره / Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
