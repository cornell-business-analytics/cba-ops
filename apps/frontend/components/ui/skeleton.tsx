import { cn } from "@/lib/utils";

/** Shimmering placeholder shown while content loads. */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("skeleton rounded-md", className)} aria-hidden {...props} />;
}

/** A stack of row placeholders, for lists and tables. */
function SkeletonRows({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("divide-y", className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
          <Skeleton className="h-3.5" style={{ width: `${28 + ((i * 17) % 30)}%` }} />
          <Skeleton className="ml-auto h-3.5 w-16" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder for a whole detail page (header + a couple of cards). */
function SkeletonPage({ className }: { className?: string }) {
  return (
    <div className={cn("p-6 max-w-2xl space-y-6", className)} role="status" aria-label="Loading">
      <div className="flex items-center gap-4">
        <Skeleton className="h-16 w-16 rounded-full" />
        <div className="space-y-2 flex-1">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3.5 w-32" />
        </div>
      </div>
      {[0, 1].map((k) => (
        <div key={k} className="rounded-xl border bg-card shadow-surface p-4 space-y-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-5/6" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      ))}
    </div>
  );
}

export { Skeleton, SkeletonRows, SkeletonPage };
