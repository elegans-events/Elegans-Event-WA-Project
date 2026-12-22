export default function Loading() {
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-ink/92 text-white backdrop-blur-sm" role="status" aria-label="Loading">
      <div className="flex flex-col items-center gap-4">
        <div className="route-loader-ring h-10 w-10 rounded-full border-2 border-white/15 border-t-rose" />
        <p className="text-[10px] uppercase tracking-[0.24em] text-white/70">Loading Élégans</p>
      </div>
    </div>
  );
}
