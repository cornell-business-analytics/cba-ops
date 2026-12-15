"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarPlus, GraduationCap, HeartHandshake, MapPin, MessageSquareText, UserPen, type LucideIcon } from "lucide-react";
import type { Event } from "@cba/types";
import { useAppSession } from "@/hooks/session-context";
import { useApi } from "@/hooks/use-api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { Page } from "@/components/layout/Page";
import { PageHeader } from "@/components/layout/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { currentSemester } from "@/lib/semester";
import type { MyDemographics } from "@/lib/demographics";
import { hasRole } from "@/lib/roles";


type MyChat = { evaluation: unknown; chat_outcome: string | null; cycle_active: boolean };
type Shortcut = { href: string; icon: LucideIcon; title: string; description: string; badge?: number };

export default function DashboardPage() {
  const session = useAppSession();
  const api = useApi();
  const role = session?.role ?? "member";
  const isLead = hasRole(role, "director");
  const firstName = session?.user?.name?.split(" ")[0];
  const ready = !!session?.accessToken;

  const { data: me, isLoading: meLoading } = useCurrentUser();
  const { data: events = [], isLoading: eventsLoading } = useQuery<Event[]>({
    queryKey: ["events"],
    queryFn: () => api.get("/ops/v1/events"),
    enabled: ready,
  });
  // Same key as the sidebar, so this is one shared request.
  const { data: myChats = [] } = useQuery<MyChat[]>({
    queryKey: ["my-coffee-chats"],
    queryFn: () => api.get("/ops/v1/my-coffee-chats"),
    enabled: ready,
    staleTime: 60_000,
  });
  // Same key as the profile card. Only used to decide whether to show the prompt.
  const { data: myDemo } = useQuery<MyDemographics>({
    queryKey: ["demographics", "me"],
    queryFn: () => api.get("/ops/v1/demographics/me"),
    enabled: ready,
    staleTime: 5 * 60_000,
  });
  const answeredDiversity =
    !myDemo || myDemo.gender !== null || myDemo.race.length > 0 || myDemo.is_international !== null;
  const chatsToScore = myChats.filter((c) => c.cycle_active && !c.evaluation && !c.chat_outcome).length;

  const shortcuts: Shortcut[] = [
    ...(me?.membership_id
      ? [{ href: `/members/${me.membership_id}`, icon: UserPen, title: "Edit your profile", description: "Your photo, bio and details on the team page" }]
      : []),
    {
      href: "/my-coffee-chats",
      icon: MessageSquareText,
      title: "Your coffee chats",
      description:
        chatsToScore > 0
          ? `${chatsToScore} waiting for your score`
          : myChats.length > 0
            ? "All scored"
            : "Nothing assigned to you yet",
      badge: chatsToScore,
    },
    ...(me?.membership_id && !answeredDiversity
      ? [{ href: `/members/${me.membership_id}#diversity`, icon: HeartHandshake, title: "Diversity info", description: "Optional and private: e-board sees totals only" }]
      : []),
    ...(isLead
      ? [{ href: "/alumni", icon: GraduationCap, title: "Alumni", description: "Where CBA alumni are now and how to reach them" }]
      : []),
  ];

  const now = new Date();
  const upcoming = events
    .filter((e) => new Date(e.event_date) >= now)
    .sort((a, b) => new Date(a.event_date).getTime() - new Date(b.event_date).getTime())
    .slice(0, 5);

  return (
    <Page>
      <PageHeader eyebrow={currentSemester().label} title={firstName ? `Welcome back, ${firstName}` : "Dashboard"} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {meLoading
          ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-[92px] rounded-xl" />)
          : shortcuts.map(({ href, icon: Icon, title, description, badge }) => (
              <Link
                key={href}
                href={href}
                className="group flex items-start gap-3 rounded-xl border bg-card p-4 shadow-surface transition-[border-color,box-shadow] hover:border-foreground/15 hover:shadow-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {title}
                    {!!badge && (
                      <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold leading-4 text-white tabular-nums">
                        {badge}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>
                </span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
      </div>

      <section className="rounded-xl border bg-card shadow-surface">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h2 className="text-sm font-semibold">Upcoming events</h2>
          <Link
            href="/events"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            All events <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        {eventsLoading ? (
          <div className="space-y-4 p-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : upcoming.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <CalendarPlus className="h-5 w-5 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">Nothing on the calendar</p>
            <Link href="/events" className="mt-1 text-sm text-primary hover:underline">
              Add an event
            </Link>
          </div>
        ) : (
          <ul className="divide-y">
            {upcoming.map((event) => {
              const d = new Date(event.event_date);
              const days = Math.round((d.getTime() - now.getTime()) / 86_400_000);
              return (
                <li key={event.id} className="flex items-center gap-4 px-5 py-3">
                  <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border bg-background">
                    <span className="text-[9px] font-semibold uppercase leading-none tracking-wider text-primary">
                      {d.toLocaleDateString("en-US", { month: "short" })}
                    </span>
                    <span className="mt-0.5 text-base font-semibold leading-none tabular-nums">{d.getDate()}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{event.title}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                      {d.toLocaleDateString("en-US", { weekday: "short" })} ·{" "}
                      {d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                      {event.location && (
                        <>
                          <MapPin className="ml-1 h-3 w-3 shrink-0" />
                          <span className="truncate">{event.location}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums",
                      days <= 2 ? "bg-primary/10 text-primary" : "text-muted-foreground",
                    )}
                  >
                    {days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${days}d`}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Page>
  );
}
