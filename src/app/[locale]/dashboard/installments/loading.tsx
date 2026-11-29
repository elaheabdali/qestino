import { Bar, HeadingSkeleton, StatGridSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div>
      <HeadingSkeleton />
      <StatGridSkeleton count={4} />
      <div aria-hidden className="mt-6 space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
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
