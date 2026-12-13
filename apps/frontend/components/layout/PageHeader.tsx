import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  /** One line under the title saying what the page is for. */
  description?: ReactNode;
  /** @deprecated use description */
  subtitle?: ReactNode;
  /** Buttons on the right. */
  actions?: ReactNode;
  /** @deprecated use actions */
  action?: ReactNode;
  /** Small label above the title, e.g. the semester. */
  eyebrow?: ReactNode;
  /** A link back to the parent page. */
  back?: { href: string; label: string };
  className?: string;
}

export function PageHeader({ title, description, subtitle, actions, action, eyebrow, back, className }: PageHeaderProps) {
  const desc = description ?? subtitle;
  const right = actions ?? action;
  return (
    <header className={cn("space-y-3", className)}>
      {back && (
        <Link
          href={back.href}
          className="-ml-1 inline-flex items-center gap-1 rounded px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          {eyebrow && (
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{eyebrow}</p>
          )}
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          {desc && <p className="max-w-2xl text-sm text-muted-foreground">{desc}</p>}
        </div>
        {right && <div className="flex shrink-0 flex-wrap items-center gap-2">{right}</div>}
      </div>
    </header>
  );
}
