"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

/**
 * Positions a pill behind whichever child matches `activeSelector`, so the
 * highlight slides between options instead of jumping. Re-measures when the
 * active option changes, when labels change size, and when the container resizes.
 */
export function useSlidingPill<T extends HTMLElement>(activeSelector: string) {
  const ref = useRef<T>(null);
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });
  const measured = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const active = el.querySelector<HTMLElement>(activeSelector);
      if (!active) {
        setStyle({ opacity: 0 });
        return;
      }
      setStyle({
        width: active.offsetWidth,
        height: active.offsetHeight,
        transform: `translate(${active.offsetLeft}px, ${active.offsetTop}px)`,
        opacity: 1,
        // No slide on first paint: the pill should start where it belongs.
        transition: measured.current ? undefined : "none",
      });
      measured.current = true;
    };
    measure();
    const mo = new MutationObserver(measure);
    mo.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-state", "data-active", "aria-current"] });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  }, [activeSelector]);

  return { ref, style };
}

/** Classes for the pill element itself; pair with `style` from the hook. */
export const PILL_CLASS =
  "pointer-events-none absolute left-0 top-0 transition-[transform,width,height] duration-200 ease-out motion-reduce:transition-none";
