import { Skeleton, SkeletonRows } from "@/components/ui/skeleton";

// Shown instantly while the next page loads, so clicking in the sidebar always
// gives immediate feedback instead of a frozen screen.
export default function AppLoading() {
  return (
    <div className="p-6 space-y-5" role="status" aria-label="Loading page">
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3.5 w-32" />
      </div>
      <div className="rounded-lg border bg-white overflow-hidden">
        <SkeletonRows rows={8} />
      </div>
    </div>
  );
}
