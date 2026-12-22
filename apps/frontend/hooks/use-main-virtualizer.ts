"use client";

import { useLayoutEffect, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

/**
 * Renders only the rows of a long table body that are near the screen.
 * Ops pages scroll inside the layout's <main>, not the window, so this measures
 * the body's offset within <main> (re-measured when content above it changes size).
 *
 * The table can mount later (after loading, on tab switch); `ref` is a callback ref.
 *
 * Usage: put `ref` on the <tbody>, give each rendered <tr> `data-index` and
 * `ref={virtualizer.measureElement}`, and render `padTop` / `padBottom` spacer rows.
 */
export function useMainVirtualizer(count: number, estimateSize: number) {
  const [el, ref] = useState<HTMLTableSectionElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useLayoutEffect(() => {
    const main = el?.closest("main");
    if (!el || !main) return;
    const measure = () => {
      const offset = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      setScrollMargin((prev) => (Math.abs(prev - offset) < 1 ? prev : offset));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (main.firstElementChild) ro.observe(main.firstElementChild);
    return () => ro.disconnect();
  }, [el]);

  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => el?.closest("main") ?? null,
    estimateSize: () => estimateSize,
    overscan: 10,
    scrollMargin,
  });

  const items = virtualizer.getVirtualItems();
  const padTop = items.length ? items[0].start - scrollMargin : 0;
  const padBottom = items.length ? virtualizer.getTotalSize() - (items[items.length - 1].end - scrollMargin) : 0;

  return { ref, virtualizer, items, padTop, padBottom };
}
