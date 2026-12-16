"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

const links = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/team", label: "Team" },
  { href: "/clients", label: "Clients" },
  { href: "/recruitment", label: "Recruitment" },
  { href: "/contact", label: "Contact" },
];

// /team/some-member still counts as Team; Home only matches itself.
const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/** Green underline that slides to the current page's link. */
function useUnderline(pathname: string) {
  const listRef = useRef<HTMLUListElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });
  const placed = useRef(false);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const active = list.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!active) {
        setStyle({ opacity: 0, transition: "opacity 150ms" });
        return;
      }
      const l = active.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      setStyle({
        width: l.width,
        transform: `translateX(${l.left - box.left}px)`,
        opacity: 1,
        // Appear in place on first load; slide after that.
        transition: placed.current ? undefined : "none",
      });
      placed.current = true;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [pathname]);

  return { listRef, style };
}

export function Nav() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const underline = useUnderline(pathname);

  return (
    <header className="sticky top-0 z-50 border-b border-gray-100 bg-white shadow-sm">
      <nav
        className="container-section flex h-16 items-center justify-between"
        aria-label="Main navigation"
      >
        <Link href="/" className="flex items-center gap-2.5 group" aria-label="Cornell Business Analytics home">
          <Image src="/logo.png" alt="" aria-hidden={true} width={32} height={32} />
          <span className="font-sans text-sm font-semibold leading-tight text-cba-dark group-hover:text-cba-green transition-colors">
            cornell<br />business analytics club
          </span>
        </Link>

        {/* Desktop nav */}
        <ul ref={underline.listRef} className="relative hidden items-center gap-6 md:flex">
          <span
            aria-hidden
            className="pointer-events-none absolute left-0 top-1/2 mt-3 h-0.5 rounded-full bg-cba-green transition-[transform,width] duration-300 ease-out motion-reduce:transition-none"
            style={underline.style}
          />
          {links.map(({ href, label }) => (
            <li key={href}>
              <Link
                href={href}
                aria-current={isActive(pathname, href) ? "page" : undefined}
                className={[
                  "text-sm font-medium transition-colors duration-300 hover:text-cba-green",
                  isActive(pathname, href) ? "text-cba-green" : "text-cba-dark",
                ].join(" ")}
              >
                {label}
              </Link>
            </li>
          ))}
          <li>
            <a
              href={process.env.NEXT_PUBLIC_OPS_URL ?? "https://cba-ops.vercel.app/"}
              className="rounded-md bg-cba-green px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-cba-green-dark"
            >
              Log In
            </a>
          </li>
        </ul>

        {/* Mobile hamburger */}
        <button
          className="flex flex-col gap-1.5 p-2 md:hidden"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span
            className={`block h-0.5 w-6 bg-cba-dark transition-transform ${menuOpen ? "translate-y-2 rotate-45" : ""}`}
          />
          <span
            className={`block h-0.5 w-6 bg-cba-dark transition-opacity ${menuOpen ? "opacity-0" : ""}`}
          />
          <span
            className={`block h-0.5 w-6 bg-cba-dark transition-transform ${menuOpen ? "-translate-y-2 -rotate-45" : ""}`}
          />
        </button>
      </nav>

      {/* Mobile menu */}
      {menuOpen && (
        <div className="border-t border-gray-100 bg-white md:hidden">
          <ul className="container-section flex flex-col py-4 gap-1">
            {links.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setMenuOpen(false)}
                  className={[
                    "block rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-cba-gray hover:text-cba-green",
                    isActive(pathname, href) ? "text-cba-green" : "text-cba-dark",
                  ].join(" ")}
                >
                  {label}
                </Link>
              </li>
            ))}
            <li className="mt-2 pt-2 border-t border-gray-100">
              <a
                href={process.env.NEXT_PUBLIC_OPS_URL ?? "https://cba-ops.vercel.app/"}
                onClick={() => setMenuOpen(false)}
                className="block rounded-md bg-cba-green px-3 py-2 text-sm font-medium text-white hover:bg-cba-green-dark transition-colors"
              >
                Log In
              </a>
            </li>
          </ul>
        </div>
      )}
    </header>
  );
}
