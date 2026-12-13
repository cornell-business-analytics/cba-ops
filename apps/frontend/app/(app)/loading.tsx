import { Skeleton, SkeletonRows } from "@/components/ui/skeleton";

// Shown instantly while the next page loads, so clicking in the sidebar always
// gives immediate feedback instead of a frozen screen.
export default function AppLoading() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-6 py-7 lg:px-10 lg:py-9" role="status" aria-label="Loading page">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-3.5 w-32" />
      </div>
      <div className="rounded-xl border bg-card shadow-surface overflow-hidden">
        <SkeletonRows rows={8} />
      </div>
    </div>
  );
}
