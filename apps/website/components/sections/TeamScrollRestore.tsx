"use client";

import { useEffect } from "react";

const KEY = "cba-team-scroll";
const MAX_AGE_MS = 30 * 60 * 1000;

/**
 * Coming back from a member's profile lands you where you were on the team page,
 * not at the top. Works for the "Back to team" link and the browser back button.
 */
export function TeamScrollRestore() {
  useEffect(() => {
    // Remember the spot when a member card is opened.
    const onClick = (e: MouseEvent) => {
      const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="/team/"]');
      if (!link) return;
      sessionStorage.setItem(KEY, JSON.stringify({ y: window.scrollY, t: Date.now() }));
    };
    document.addEventListener("click", onClick, true);

    // Restore it once, if this visit is a return from a profile. The saved spot is
    // cleared only when the restore finishes, so a re-run of this effect still sees it.
    const raw = sessionStorage.getItem(KEY);
    const done = () => sessionStorage.removeItem(KEY);
    let frame = 0;
    if (raw) {
      try {
        const { y, t } = JSON.parse(raw) as { y: number; t: number };
        if (Date.now() - t >= MAX_AGE_MS || y <= 0) done();
        else {
          // The grid may still be streaming in, so keep trying until the page is tall
          // enough, for up to 2s. Jump (not smooth-scroll), and stop if the visitor scrolls.
          const start = performance.now();
          let cancelled = false;
          const stop = () => {
            cancelled = true;
            done();
          };
          addEventListener("wheel", stop, { once: true, passive: true });
          addEventListener("touchstart", stop, { once: true, passive: true });
          addEventListener("keydown", stop, { once: true });
          const restore = () => {
            if (cancelled) return;
            window.scrollTo({ top: y, behavior: "instant" });
            if (Math.abs(window.scrollY - y) > 2 && performance.now() - start < 2000) {
              frame = requestAnimationFrame(restore);
            } else {
              done();
            }
          };
          frame = requestAnimationFrame(restore);
        }
      } catch {
        done(); // Malformed value.
      }
    }

    return () => {
      document.removeEventListener("click", onClick, true);
      cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
