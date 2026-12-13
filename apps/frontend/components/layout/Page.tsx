import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const WIDTHS = {
  narrow: "max-w-3xl",
  default: "max-w-5xl",
  wide: "max-w-7xl",
  full: "max-w-none",
} as const;

interface PageProps {
  children: ReactNode;
  /** narrow for forms and single lists, wide for big tables. */
  width?: keyof typeof WIDTHS;
  className?: string;
}

/** The frame every ops page sits in: same gutters, same width rules, same entrance. */
export function Page({ children, width = "default", className }: PageProps) {
  return (
    <div className={cn("mx-auto w-full animate-page-in space-y-6 px-6 py-7 lg:px-10 lg:py-9", WIDTHS[width], className)}>
      {children}
    </div>
  );
}
