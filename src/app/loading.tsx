export default function Loading() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas">
      <div className="flex flex-col items-center gap-3 text-sm text-muted">
        <span className="h-9 w-9 animate-pulse rounded-2xl bg-primary/80" />
        <span>در حال آماده‌سازی فضای کاری…</span>
      </div>
    </div>
  );
}
