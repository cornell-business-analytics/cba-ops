"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Check,
  ChevronsUpDown,
  ExternalLink,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useAppSession } from "@/hooks/session-context";
import { PILL_CLASS, useSlidingPill } from "@/hooks/use-sliding-pill";
import { openCommandMenu, useNavSections, type NavItem } from "./nav";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";

const COLLAPSED_KEY = "cba-sidebar-collapsed";
const ROLE_LABEL: Record<string, string> = {
  member: "Member",
  pm: "PM",
  director: "Director",
  recruitment: "Recruitment",
  eboard: "E-board",
};

export function Sidebar() {
  const pathname = usePathname();
  const session = useAppSession();
  const role = session?.role ?? "member";
  const sections = useNavSections();
  const pill = useSlidingPill<HTMLElement>('a[aria-current="page"]');

  // The most specific match wins, so /recruitment/coffee-chats doesn't also light up /recruitment.
  const allHrefs = sections.flatMap((s) => s.items.map((i) => i.href));
  const activeHref = allHrefs
    .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)[0];

  // Collapsed state is remembered per browser. Transitions start after the first
  // paint so a remembered "collapsed" doesn't animate on every page load.
  const [collapsed, setCollapsed] = useState(false);
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
    const t = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
  };

  // Show the shortcut for this keyboard; set after mount so server and client HTML match.
  const [searchHint, setSearchHint] = useState("⌘K");
  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setSearchHint("Ctrl K");
  }, []);

  return (
    <aside
      aria-label="CBA Ops navigation"
      className={cn(
        "flex h-screen shrink-0 flex-col gap-5 overflow-hidden bg-sidebar p-2 text-sidebar-foreground dark:border-r dark:border-sidebar-border",
        animate && "transition-[width] duration-200 ease-[cubic-bezier(0.2,0,0,1)]",
        collapsed ? "w-[60px]" : "w-60",
      )}
    >
      {/* Logo + collapse */}
      <div className="space-y-2">
        <div className={cn("flex h-10 items-center", collapsed ? "justify-center" : "justify-between pl-2")}>
          {!collapsed && (
            <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5">
              <Image src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
              <span className="truncate text-sm font-semibold tracking-wide">CBA Ops</span>
            </Link>
          )}
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="rounded-md p-2 text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {/* Icon only until the pointer is over it (or it has keyboard focus); then it opens out. */}
        <button
          type="button"
          aria-label="Search"
          title={`Search (${searchHint})`}
          onClick={openCommandMenu}
          className={cn(
            "group flex h-9 items-center gap-2 overflow-hidden whitespace-nowrap rounded-full border border-sidebar-border text-sm text-sidebar-foreground/60 transition-[width,background-color,color] duration-200 ease-out motion-reduce:transition-none",
            "hover:bg-sidebar-accent/70 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground/30",
            collapsed ? "mx-auto w-9 justify-center" : "ml-1 w-9 pl-[11px] pr-2 hover:w-[calc(100%-0.25rem)] focus-visible:w-[calc(100%-0.25rem)]",
          )}
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
                Search
              </span>
              <kbd className="rounded border border-sidebar-border px-1 font-sans text-[10px] text-sidebar-foreground/45 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
                {searchHint}
              </kbd>
            </>
          )}
        </button>
      </div>

      {/* Sections */}
      <nav ref={pill.ref} className="relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overflow-x-hidden">
        <span aria-hidden className={cn(PILL_CLASS, "rounded-full bg-sidebar-accent")} style={pill.style} />
        {sections.map((section) => (
          <div key={section.id} className="flex flex-col gap-0.5">
            {collapsed ? (
              <div className="mx-auto mb-1 h-px w-6 bg-sidebar-border" aria-hidden />
            ) : (
              <p className="px-3 pb-1 text-xs font-medium text-sidebar-foreground/50">
                {section.label}
              </p>
            )}
            {section.items.map((item) => (
              <NavLink key={item.href} item={item} active={item.href === activeHref} collapsed={collapsed} />
            ))}
          </div>
        ))}
      </nav>

      <ProfileMenu
        collapsed={collapsed}
        name={session?.user?.name ?? "Signed in"}
        image={session?.user?.image ?? undefined}
        role={ROLE_LABEL[role] ?? role}
      />
    </aside>
  );
}

function NavLink({ item, active, collapsed }: { item: NavItem; active: boolean; collapsed: boolean }) {
  const { href, label, icon: Icon, badge } = item;
  const name = badge ? `${label} (${badge} to score)` : label;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? name : undefined}
      title={collapsed ? name : undefined}
      className={cn(
        "relative z-10 flex h-9 shrink-0 items-center gap-2.5 rounded-full text-sm transition-colors",
        collapsed ? "mx-auto w-10 justify-center" : "px-3",
        active
          ? "font-medium text-sidebar-accent-foreground"
          : "text-sidebar-foreground/70 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
      {!!badge &&
        (collapsed ? (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-sidebar" />
        ) : (
          <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold leading-4 text-white tabular-nums">
            {badge}
          </span>
        ))}
    </Link>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

const THEMES: { value: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

function ProfileMenu({
  collapsed,
  name,
  image,
  role,
}: {
  collapsed: boolean;
  name: string;
  image?: string;
  role: string;
}) {
  const { choice, setChoice } = useTheme();
  const website = process.env.NEXT_PUBLIC_WEBSITE_URL ?? "https://cornellbusinessanalytics.org";
  const item =
    "flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground";

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Account menu for ${name}`}
          title={collapsed ? name : undefined}
          className={cn(
            "flex items-center gap-2.5 rounded-lg text-left outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-foreground/30 data-[state=open]:bg-sidebar-accent",
            collapsed ? "mx-auto p-1" : "w-full p-2",
          )}
        >
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sidebar-accent text-xs font-semibold">
            {image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              initials(name)
            )}
          </span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium leading-tight">{name}</span>
                <span className="block truncate text-xs text-sidebar-foreground/55">{role}</span>
              </span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-sidebar-foreground/45" />
            </>
          )}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side={collapsed ? "right" : "top"}
          align={collapsed ? "end" : "start"}
          sideOffset={8}
          className="z-50 w-56 rounded-lg border bg-popover p-1 text-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <DropdownMenu.Label className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">
            Theme
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={choice} onValueChange={(v) => setChoice(v as ThemeChoice)}>
            {THEMES.map(({ value, label, icon: Icon }) => (
              <DropdownMenu.RadioItem key={value} value={value} className={item}>
                <Icon className="h-4 w-4 text-muted-foreground" />
                {label}
                <DropdownMenu.ItemIndicator className="ml-auto">
                  <Check className="h-4 w-4" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item asChild className={item}>
            <a href={website} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4 text-muted-foreground" /> View website
            </a>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={cn(item, "text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive")}
            onSelect={() => signOut({ callbackUrl: "/login" })}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
