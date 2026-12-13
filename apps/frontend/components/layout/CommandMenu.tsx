"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { CornerDownLeft, ExternalLink, LogOut, Monitor, Moon, Search, Sun, User, type LucideIcon } from "lucide-react";
import type { MembershipDetail } from "@cba/types";
import { useApi } from "@/hooks/use-api";
import { useAppSession } from "@/hooks/session-context";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { OPEN_COMMAND_MENU, useNavSections } from "./nav";

type Command = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  keywords?: string;
  run: () => void;
};

const MAX_PEOPLE = 6;

/** ⌘K / Ctrl+K (or "/"): jump to any page or member, or switch theme, from anywhere. */
export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const session = useAppSession();
  const api = useApi();
  const sections = useNavSections();
  const { setChoice } = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_COMMAND_MENU, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_COMMAND_MENU, onOpen);
    };
  }, []);

  // Members load the first time the menu opens, then come from the shared cache.
  const { data: members = [] } = useQuery<MembershipDetail[]>({
    queryKey: ["members"],
    queryFn: () => api.get("/ops/v1/members"),
    enabled: open && !!session?.accessToken,
    staleTime: 5 * 60 * 1000,
  });

  const website = process.env.NEXT_PUBLIC_WEBSITE_URL ?? "https://cornellbusinessanalytics.org";
  const go = (href: string) => () => router.push(href);

  const commands = useMemo<Command[]>(() => {
    const pages: Command[] = sections.flatMap((s) =>
      s.items.map((i) => ({
        id: `page:${i.href}`,
        group: "Pages",
        label: i.label,
        hint: s.label,
        icon: i.icon,
        run: go(i.href),
      })),
    );
    const people: Command[] = members.filter((m) => m.is_active).map((m) => ({
      id: `member:${m.id}`,
      group: "Members",
      label: m.user_name,
      hint: [m.role_title, m.grad_year].filter(Boolean).join(" · "),
      icon: User,
      keywords: `${m.user_email} ${m.major ?? ""}`,
      run: go(`/members/${m.id}`),
    }));
    const actions: Command[] = [
      { id: "theme:light", group: "Actions", label: "Switch to light theme", icon: Sun, keywords: "appearance mode", run: () => setChoice("light") },
      { id: "theme:dark", group: "Actions", label: "Switch to dark theme", icon: Moon, keywords: "appearance mode night", run: () => setChoice("dark") },
      { id: "theme:system", group: "Actions", label: "Use system theme", icon: Monitor, keywords: "appearance mode auto", run: () => setChoice("system") },
      { id: "website", group: "Actions", label: "Open the public website", icon: ExternalLink, run: () => window.open(website, "_blank", "noopener") },
      { id: "signout", group: "Actions", label: "Sign out", icon: LogOut, keywords: "log out", run: () => signOut({ callbackUrl: "/login" }) },
    ];
    return [...pages, ...people, ...actions];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, members, website]);

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return commands.filter((c) => c.group !== "Members");
    const words = q.split(/\s+/);
    const hits = commands.filter((c) => {
      const hay = `${c.label} ${c.hint ?? ""} ${c.keywords ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    // Labels that start with the query rank first; people are capped so pages stay visible.
    const starts = (c: Command) => (c.label.toLowerCase().startsWith(q) ? 0 : 1);
    const sorted = hits.sort((a, b) => starts(a) - starts(b));
    let people = 0;
    return sorted.filter((c) => c.group !== "Members" || ++people <= MAX_PEOPLE);
  }, [commands, q]);

  const groups = useMemo(() => {
    const order = ["Pages", "Members", "Actions"];
    return order
      .map((g) => ({ group: g, items: results.filter((r) => r.group === g) }))
      .filter((g) => g.items.length > 0);
  }, [results]);
  const flat = groups.flatMap((g) => g.items);

  useEffect(() => setActive(0), [q, open]);
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    setOpen(false);
    c.run();
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[14vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border bg-popover text-foreground shadow-raised data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98] data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
        >
          <Dialog.Title className="sr-only">Search CBA Ops</Dialog.Title>
          <div className="flex items-center gap-3 border-b px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, flat.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  run(flat[active]);
                }
              }}
              placeholder="Search pages, members, actions…"
              aria-label="Search pages, members and actions"
              role="combobox"
              aria-expanded
              aria-controls="command-list"
              aria-activedescendant={flat[active] ? `cmd-${active}` : undefined}
              className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">esc</kbd>
          </div>

          <div ref={listRef} id="command-list" role="listbox" className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
            {flat.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">No results for “{query}”</p>
            ) : (
              groups.map(({ group, items }) => (
                <div key={group} className="mb-1 last:mb-0">
                  <p className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{group}</p>
                  {items.map((c) => {
                    const i = flat.indexOf(c);
                    const Icon = c.icon;
                    return (
                      <div
                        key={c.id}
                        id={`cmd-${i}`}
                        data-index={i}
                        role="option"
                        aria-selected={i === active}
                        onMouseMove={() => setActive(i)}
                        onClick={() => run(c)}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm",
                          i === active ? "bg-accent text-accent-foreground" : "text-foreground",
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{c.label}</span>
                        {c.hint && <span className="ml-auto truncate pl-3 text-xs text-muted-foreground">{c.hint}</span>}
                        {i === active && <CornerDownLeft className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground", !c.hint && "ml-auto")} />}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="flex items-center gap-4 border-t bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> to move
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd> to open
            </span>
            <span className="ml-auto flex items-center gap-1">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd> anywhere
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border bg-card px-1 font-sans text-[10px] leading-4">{children}</kbd>;
}
