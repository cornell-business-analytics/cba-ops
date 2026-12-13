"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronsUpDown,
  ClipboardList,
  Coffee,
  ExternalLink,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Sun,
  UserSearch,
  Users,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useAppSession } from "@/hooks/session-context";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon; badge?: number };
type NavSection = { id: string; label: string; items: NavItem[] };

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
  const isEboard = role === "eboard";
  const isLead = role === "director" || role === "recruitment" || role === "eboard";

  // Coffee chats assigned to me that I haven't scored yet.
  const api = useApi();
  const { data: myChats } = useQuery<{ evaluation: unknown; chat_outcome: string | null; cycle_active: boolean }[]>({
    queryKey: ["my-coffee-chats"],
    queryFn: () => api.get("/ops/v1/my-coffee-chats"),
    enabled: !!session?.accessToken,
    staleTime: 60_000,
  });
  const pendingChats = myChats?.filter((c) => c.cycle_active && !c.evaluation && !c.chat_outcome).length ?? 0;

  const sections: NavSection[] = [
    {
      id: "main",
      label: "Main",
      items: [
        { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        { href: "/members", label: "Members", icon: Users },
        { href: "/events", label: "Events", icon: CalendarDays },
        { href: "/analytics", label: "Analytics", icon: BarChart3 },
        { href: "/design-requests", label: "Design Requests", icon: Wand2 },
      ],
    },
    {
      id: "recruitment",
      label: "Recruitment",
      items: [
        ...(isLead
          ? [
              { href: "/recruitment", label: "Recruitment", icon: UserSearch },
              { href: "/recruitment/coffee-chats", label: "Coffee Chats", icon: Coffee },
            ]
          : []),
        ...((myChats?.length ?? 0) > 0
          ? [{ href: "/my-coffee-chats", label: "My Coffee Chats", icon: MessageSquareText, badge: pendingChats }]
          : []),
      ],
    },
    {
      id: "admin",
      label: "Admin",
      items: [
        ...(isLead
          ? [
              { href: "/members/edit-requests", label: "Edit Requests", icon: ClipboardList },
              { href: "/alumni", label: "Alumni", icon: GraduationCap },
            ]
          : []),
        ...(isEboard ? [{ href: "/members/access", label: "Access", icon: ShieldCheck }] : []),
      ],
    },
  ].filter((s) => s.items.length > 0);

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

  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearchAfterExpand = useRef(false);
  useEffect(() => {
    if (!collapsed && focusSearchAfterExpand.current) {
      searchRef.current?.focus();
      focusSearchAfterExpand.current = false;
    }
  }, [collapsed]);
  // "/" jumps to the search box from anywhere that isn't already a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      e.preventDefault();
      if (collapsed) {
        focusSearchAfterExpand.current = true;
        toggle();
      } else searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed]);

  const q = query.trim().toLowerCase();
  const visible = sections
    .map((s) => ({ ...s, items: s.items.filter((i) => i.label.toLowerCase().includes(q)) }))
    .filter((s) => s.items.length > 0);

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

        {collapsed ? (
          <button
            type="button"
            aria-label="Search pages"
            title="Search (/)"
            onClick={() => {
              focusSearchAfterExpand.current = true;
              toggle();
            }}
            className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-sidebar-border text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <Search className="h-4 w-4" />
          </button>
        ) : (
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-sidebar-foreground/50" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search"
              aria-label="Search pages"
              className="h-9 w-full rounded-full border border-sidebar-border bg-sidebar-accent/40 pl-8 pr-8 text-sm text-sidebar-foreground placeholder:text-sidebar-foreground/45 outline-none transition-colors focus:border-sidebar-foreground/30 focus:bg-sidebar-accent/70 [&::-webkit-search-cancel-button]:hidden"
            />
            <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-sidebar-border px-1 text-[10px] text-sidebar-foreground/40">
              /
            </kbd>
          </label>
        )}
      </div>

      {/* Sections */}
      <nav className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overflow-x-hidden">
        {visible.map((section) => (
          <div key={section.id} className="flex flex-col gap-0.5">
            {collapsed ? (
              <div className="mx-auto mb-1 h-px w-6 bg-sidebar-border" aria-hidden />
            ) : (
              <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-sidebar-foreground/45">
                {section.label}
              </p>
            )}
            {section.items.map((item) => (
              <NavLink key={item.href} item={item} active={item.href === activeHref} collapsed={collapsed} />
            ))}
          </div>
        ))}
        {visible.length === 0 && <p className="px-3 text-xs text-sidebar-foreground/50">No matching pages.</p>}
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
        "relative flex h-9 items-center gap-2.5 rounded-full text-sm transition-colors",
        collapsed ? "mx-auto w-10 justify-center" : "px-3",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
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
