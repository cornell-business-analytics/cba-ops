"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Coffee,
  MapPin,
  MessageSquareText,
  Users,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import type { AnalyticsOverview, Event } from "@cba/types";
import { useAppSession } from "@/hooks/session-context";
import { useApi } from "@/hooks/use-api";
import { Page } from "@/components/layout/Page";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatCard } from "@/components/ui/stat-card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function getSemester(): string {
  const now = new Date();
  const year = now.getFullYear();
  return now.getMonth() >= 7 ? `Fall ${year}` : `Spring ${year}`;
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

type MyChat = { evaluation: unknown; chat_outcome: string | null; cycle_active: boolean };
type EditRequest = { id: string };
type DesignRequest = { id: string; status: string };
type Todo = { href: string; icon: LucideIcon; label: string; count: number };

export default function DashboardPage() {
  const session = useAppSession();
  const api = useApi();
  const role = session?.role ?? "member";
  const isLead = role === "director" || role === "recruitment" || role === "eboard";
  const firstName = session?.user?.name?.split(" ")[0];
  const ready = !!session?.accessToken;

  const { data: overview, isLoading: statsLoading } = useQuery<AnalyticsOverview>({
    queryKey: ["analytics", "overview"],
    queryFn: () => api.get("/ops/v1/analytics/overview"),
    enabled: ready,
    staleTime: 2 * 60 * 1000,
  });
  const { data: events = [], isLoading: eventsLoading } = useQuery<Event[]>({
    queryKey: ["events"],
    queryFn: () => api.get("/ops/v1/events"),
    enabled: ready,
  });
  // Same keys as the sidebar and the review pages, so these requests are shared, not repeated.
  const { data: myChats = [] } = useQuery<MyChat[]>({
    queryKey: ["my-coffee-chats"],
    queryFn: () => api.get("/ops/v1/my-coffee-chats"),
    enabled: ready,
    staleTime: 60_000,
  });
  const { data: editRequests = [] } = useQuery<EditRequest[]>({
    queryKey: ["edit-requests", "pending"],
    queryFn: () => api.get("/ops/v1/edit-requests?pending_only=true"),
    enabled: ready && isLead,
  });
  const { data: designRequests = [] } = useQuery<DesignRequest[]>({
    queryKey: ["design-requests"],
    queryFn: () => api.get("/ops/v1/design-requests"),
    enabled: ready && isLead,
  });

  const now = new Date();
  const upcoming = events
    .filter((e) => new Date(e.event_date) >= now)
    .sort((a, b) => new Date(a.event_date).getTime() - new Date(b.event_date).getTime())
    .slice(0, 5);

  const chatsToScore = myChats.filter((c) => c.cycle_active && !c.evaluation && !c.chat_outcome).length;
  const todos: Todo[] = [
    { href: "/my-coffee-chats", icon: MessageSquareText, label: "Coffee chats to score", count: chatsToScore },
    ...(isLead
      ? [
          { href: "/members/edit-requests", icon: ClipboardList, label: "Profile edits to review", count: editRequests.length },
          {
            href: "/design-requests",
            icon: Wand2,
            label: "Design requests to review",
            count: designRequests.filter((d) => d.status === "pending" || d.status === "pr_open").length,
          },
        ]
      : []),
  ].filter((t) => t.count > 0);

  return (
    <Page width="wide">
      <PageHeader
        eyebrow={getSemester()}
        title={firstName ? `${greeting()}, ${firstName}` : "Dashboard"}
        description="Here's what's happening in CBA."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active members" value={overview?.total_members ?? 0} icon={Users} loading={statsLoading} href="/members" />
        <StatCard
          label="Events this semester"
          value={overview?.events_this_semester ?? 0}
          icon={CalendarDays}
          loading={statsLoading}
          href="/events"
        />
        <StatCard
          label="Coffee chats paired"
          value={overview?.total_coffee_chats ?? 0}
          icon={Coffee}
          hint={overview ? `${overview.unique_coffee_chats} unique applicants` : undefined}
          loading={statsLoading}
          href={isLead ? "/recruitment/coffee-chats" : undefined}
        />
        <StatCard
          label="My chats to score"
          value={chatsToScore}
          icon={MessageSquareText}
          tone={chatsToScore > 0 ? "attention" : "default"}
          hint={chatsToScore > 0 ? "Score them while they're fresh" : "You're all caught up"}
          href={myChats.length > 0 ? "/my-coffee-chats" : undefined}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <section className="rounded-xl border bg-card shadow-surface lg:col-span-3">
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

        <section className="rounded-xl border bg-card shadow-surface lg:col-span-2">
          <div className="border-b px-5 py-3.5">
            <h2 className="text-sm font-semibold">Needs your attention</h2>
          </div>
          {todos.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-10 text-center">
              <CheckCircle2 className="h-5 w-5 text-primary" />
              <p className="mt-2 text-sm font-medium">You&apos;re all caught up</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Nothing is waiting on you right now.</p>
            </div>
          ) : (
            <ul className="p-2">
              {todos.map(({ href, icon: Icon, label, count }) => (
                <li key={href}>
                  <Link href={href} className="group flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted">
                    <span className="flex h-8 w-8 items-center justify-center rounded-md bg-amber-100 text-amber-700">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="flex-1 text-sm font-medium">{label}</span>
                    <span className="rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold tabular-nums text-background">
                      {count}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Page>
  );
}
