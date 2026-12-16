"use client";

import type { ReactNode } from "react";
import { PILL_CLASS, useSlidingPill } from "@/hooks/use-sliding-pill";
import { cn } from "@/lib/utils";

interface Option<T extends string> {
  value: T;
  label: ReactNode;
}

/** A small one-of-N switch whose highlight slides to the chosen option. */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  className,
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly Option<T>[];
  className?: string;
  "aria-label"?: string;
}) {
  const { ref, style } = useSlidingPill<HTMLDivElement>('[data-active="true"]');
  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("relative inline-flex rounded-md border bg-card p-0.5 text-xs", className)}
    >
      <span aria-hidden className={cn(PILL_CLASS, "rounded bg-foreground")} style={style} />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            data-active={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative z-10 rounded px-2.5 py-1.5 transition-colors duration-200",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "text-background" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
