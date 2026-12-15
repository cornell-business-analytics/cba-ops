"use client";

import { useAppSession } from "@/hooks/session-context";
import { useQuery } from "@tanstack/react-query";
import { Users, UserSearch, Coffee, Users2 } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/layout/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { BarList } from "@/components/analytics/BarList";
import { DiversitySection } from "@/components/analytics/DiversitySection";
import type { AnalyticsOverview, MembersAnalytics } from "@cba/types";
import { Page } from "@/components/layout/Page";

export default function AnalyticsPage() {
  const session = useAppSession();
  const api = useApi();

  const { data: overview } = useQuery<AnalyticsOverview>({
    queryKey: ["analytics", "overview"],
    queryFn: () => api.get("/ops/v1/analytics/overview"),
    enabled: !!session?.accessToken,
    staleTime: 2 * 60 * 1000,
  });

  const { data: members } = useQuery<MembersAnalytics>({
    queryKey: ["analytics", "members"],
    queryFn: () => api.get("/ops/v1/analytics/members"),
    enabled: !!session?.accessToken,
    staleTime: 5 * 60 * 1000,
  });

  const gradYearData = Object.entries(members?.grad_year_distribution ?? {})
    .map(([year, value]) => ({ name: year, value }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const majorData = Object.entries(members?.major_distribution ?? {})
    .map(([name, value]) => ({ name, value }));

  const stats = [
    { label: "Active members", value: overview?.total_members, icon: Users },
    { label: "Active candidates", value: overview?.active_candidates, icon: UserSearch },
    { label: "Coffee chats", value: overview?.total_coffee_chats, icon: Coffee },
    { label: "Applicants chatted", value: overview?.unique_coffee_chats, icon: Users2 },
  ];

  return (
    <Page width="wide">
      <PageHeader title="Analytics" description="Who is in CBA right now, and how recruitment is going." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(({ label, value, icon }) => (
          <StatCard key={label} label={label} value={value ?? 0} icon={icon} loading={value === undefined} />
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">Graduation year</CardTitle>
          </CardHeader>
          <CardContent>
            {gradYearData.length > 0 ? (
              <BarList data={gradYearData} keepOrder />
            ) : members ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No graduation years on file yet.</p>
            ) : (
              <Skeleton className="h-32 w-full" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">Majors</CardTitle>
          </CardHeader>
          <CardContent>
            {majorData.length > 0 ? (
              <BarList data={majorData} />
            ) : members ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No majors on file yet.</p>
            ) : (
              <Skeleton className="h-32 w-full" />
            )}
          </CardContent>
        </Card>
      </div>

      {session?.role === "eboard" && <DiversitySection />}
    </Page>
  );
}
