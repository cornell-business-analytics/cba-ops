"use client";

import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  Coffee,
  GraduationCap,
  LayoutDashboard,
  MessageSquareText,
  ShieldCheck,
  UserSearch,
  Users,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useAppSession } from "@/hooks/session-context";

export type NavItem = { href: string; label: string; icon: LucideIcon; badge?: number };
export type NavSection = { id: string; label: string; items: NavItem[] };

/** The pages this user can reach, grouped as the sidebar shows them. Shared with the command menu. */
export function useNavSections(): NavSection[] {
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
  ];
  return sections.filter((s) => s.items.length > 0);
}

export const OPEN_COMMAND_MENU = "cba:open-command-menu";

export function openCommandMenu() {
  window.dispatchEvent(new Event(OPEN_COMMAND_MENU));
}
