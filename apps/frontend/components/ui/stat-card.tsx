import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  /** Small line under the number. */
  hint?: ReactNode;
  /** Makes the whole card a link. */
  href?: string;
  loading?: boolean;
  /** Draws attention when something needs doing. */
  tone?: "default" | "attention";
  className?: string;
}

export function StatCard({ label, value, icon: Icon, hint, href, loading, tone = "default", className }: StatCardProps) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {href ? (
          <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground/0 transition-colors group-hover:text-muted-foreground" />
        ) : (
          Icon && <Icon className="h-4 w-4 text-muted-foreground/70" />
        )}
      </div>
      <div className="mt-3 font-display text-[28px] font-semibold leading-none tracking-tight tabular-nums">
        {loading ? <Skeleton className="h-7 w-14" /> : value}
      </div>
      {hint && <p className="mt-2 truncate text-xs text-muted-foreground">{hint}</p>}
    </>
  );
  const cls = cn(
    "group relative block rounded-xl border bg-card p-4 shadow-surface transition-[border-color,box-shadow]",
    tone === "attention" && "border-amber-300 bg-amber-50/50",
    href && "hover:border-foreground/15 hover:shadow-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    className,
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
