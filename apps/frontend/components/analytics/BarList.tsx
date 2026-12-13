import { cn } from "@/lib/utils";

interface BarListProps {
  data: { name: string; value: number }[];
  /** Keep the given order (e.g. years) instead of sorting largest first. */
  keepOrder?: boolean;
  className?: string;
}

/**
 * One row per category: name, a bar scaled to the largest value, then count and share.
 * One hue, so length carries the magnitude; text stays in text colours.
 */
export function BarList({ data, keepOrder, className }: BarListProps) {
  const rows = keepOrder ? data : [...data].sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...rows.map((r) => r.value));
  const total = rows.reduce((n, r) => n + r.value, 0) || 1;
  return (
    <ul className={cn("space-y-1", className)}>
      {rows.map((r) => {
        const share = Math.round((r.value / total) * 100);
        return (
          <li
            key={r.name}
            title={`${r.name}: ${r.value} (${share}%)`}
            className="group grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 rounded-md px-1.5 py-1 transition-colors hover:bg-muted/60 sm:grid-cols-[minmax(0,14rem)_1fr_auto]"
          >
            <span className="truncate text-sm">{r.name}</span>
            <span className="h-2 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-primary/80 transition-colors group-hover:bg-primary"
                style={{ width: `${(r.value / max) * 100}%` }}
              />
            </span>
            <span className="w-16 text-right text-sm tabular-nums">
              {r.value}
              <span className="ml-1.5 text-xs text-muted-foreground">{share}%</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
