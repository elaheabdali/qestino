/**
 * Loading skeletons (Phase 8) — dependency-free CSS-pulse blocks that
 * mirror the real layouts, so a navigation paints the page's shape
 * immediately instead of a blank wait. Rendered by the route segments'
 * loading.tsx files (the panel layout — sidebar + header — stays put;
 * only the content area pulses) and by in-page Suspense fallbacks.
 * Theme-aware via the surface tokens; aria-hidden throughout.
 */

export function Bar({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-xl bg-surface-muted ${className}`} />;
}

export function HeadingSkeleton() {
  return (
    <div aria-hidden>
      <Bar className="h-8 w-48" />
      <Bar className="mt-2 h-4 w-72 max-w-full" />
    </div>
  );
}

export function StatGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-3xl border border-border bg-surface p-5">
          <Bar className="h-4 w-24" />
          <Bar className="mt-3 h-8 w-32" />
          <Bar className="mt-2 h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

/** Panel home pages: heading + stat cards + one wide content block. */
export function PanelSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div>
      <HeadingSkeleton />
      <StatGridSkeleton count={cards} />
      <Bar className="mt-6 h-24 w-full rounded-3xl" />
    </div>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div>
      <HeadingSkeleton />
      <div aria-hidden className="mt-6 space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 rounded-3xl border border-border bg-surface p-4">
            <div className="flex items-center gap-3">
              <Bar className="h-10 w-10 rounded-lg" />
              <div>
                <Bar className="h-4 w-40" />
                <Bar className="mt-1.5 h-3 w-24" />
              </div>
            </div>
            <Bar className="h-5 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div>
      <HeadingSkeleton />
      <div aria-hidden className="mt-6 overflow-hidden rounded-3xl border border-border bg-surface">
        <div className="border-b border-border bg-surface-muted/60 px-4 py-3">
          <Bar className="h-4 w-full" />
        </div>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-border px-4 py-3.5 last:border-0">
            <Bar className="h-4 flex-1" />
            <Bar className="h-4 w-24" />
            <Bar className="h-4 w-16" />
            <Bar className="h-6 w-20 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function GridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div>
      <HeadingSkeleton />
      <div aria-hidden className="mt-6 grid gap-4 md:grid-cols-2">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="rounded-3xl border border-border bg-surface p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Bar className="h-5 w-44" />
                <Bar className="mt-2 h-3 w-28" />
              </div>
              <Bar className="h-6 w-16 rounded-full" />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Bar className="h-9" />
              <Bar className="h-9" />
              <Bar className="h-9" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div>
      <HeadingSkeleton />
      <div aria-hidden className="mt-6 space-y-4 rounded-3xl border border-border bg-surface p-5">
        <Bar className="h-4 w-32" />
        <Bar className="h-11 w-full" />
        <Bar className="h-4 w-28" />
        <Bar className="h-11 w-full" />
        <Bar className="h-11 w-full" />
        <Bar className="h-11 w-40" />
      </div>
    </div>
  );
}

/** Product / order detail: hero block on one side, content on the other. */
export function DetailSkeleton() {
  return (
    <div aria-hidden>
      <Bar className="h-5 w-28" />
      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <Bar className="h-44 w-full rounded-2xl" />
          <Bar className="mt-4 h-7 w-56" />
          <Bar className="mt-2 h-4 w-32" />
          <Bar className="mt-3 h-6 w-40" />
        </div>
        <div className="space-y-3">
          <Bar className="h-6 w-44" />
          <Bar className="h-24 w-full rounded-3xl" />
          <Bar className="h-24 w-full rounded-3xl" />
          <Bar className="h-11 w-48" />
        </div>
      </div>
    </div>
  );
}

export function ShopSkeleton({ sectionsOnly = false }: { sectionsOnly?: boolean }) {
  return (
    <div aria-hidden>
      {!sectionsOnly && (
        <>
          <Bar className="h-9 w-52" />
          <Bar className="mt-2 h-4 w-96 max-w-full" />
        </>
      )}
      {[0, 1].map((s) => (
        <div key={s} className={sectionsOnly && s === 0 ? "" : "mt-10"}>
          <Bar className="h-6 w-36" />
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-3xl border border-border bg-surface p-3">
                <Bar className="aspect-[4/3] w-full rounded-2xl" />
                <Bar className="mt-3 h-4 w-3/4" />
                <Bar className="mt-2 h-5 w-1/2" />
                <Bar className="mt-3 h-10 w-full" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function LoginSkeleton() {
  return (
    <div aria-hidden className="w-full max-w-md rounded-3xl border border-border bg-surface p-6 shadow-sm">
      <Bar className="h-6 w-40" />
      <Bar className="mt-2 h-4 w-64 max-w-full" />
      <Bar className="mt-6 h-4 w-24" />
      <Bar className="mt-2 h-11 w-full" />
      <Bar className="mt-4 h-11 w-full" />
      <Bar className="mt-5 h-4 w-full" />
    </div>
  );
}

export function LandingSkeleton() {
  return (
    <div aria-hidden className="mx-auto grid max-w-6xl gap-10 px-4 py-14 lg:grid-cols-2">
      <div>
        <Bar className="h-4 w-40" />
        <Bar className="mt-4 h-12 w-full" />
        <Bar className="mt-3 h-12 w-3/4" />
        <Bar className="mt-5 h-5 w-full" />
        <Bar className="mt-2 h-5 w-2/3" />
        <div className="mt-6 flex gap-3">
          <Bar className="h-12 w-36 rounded-full" />
          <Bar className="h-12 w-32 rounded-full" />
        </div>
      </div>
      <Bar className="h-96 w-full rounded-3xl" />
    </div>
  );
}
