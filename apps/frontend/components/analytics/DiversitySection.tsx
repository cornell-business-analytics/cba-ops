"use client";

import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi } from "@/hooks/use-api";
import { EstimateDialog } from "./EstimateDialog";
import {
  GENDER_LABELS,
  RACE_BUCKET_LABELS,
  type DemographicsSummary,
} from "@/lib/demographics";

interface Row {
  key: string;
  label: string;
  /** Share of the club, 0-100; null when the group is too small to show. */
  club: number | null;
  /** Count behind `club`, for the label; null when hidden. */
  count: number | null;
  cornell?: number;
}

/**
 * Club share as a bar, Cornell's share as a tick on the same track, both also as
 * text, so the comparison never depends on colour or on reading the tick alone.
 */
function CompareList({ rows, countLabel }: { rows: Row[]; countLabel: (r: Row) => string }) {
  return (
    <ul className="space-y-1">
      <li className="grid grid-cols-[minmax(0,12rem)_1fr_4.5rem_4rem] gap-3 px-1.5 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        <span />
        <span />
        <span className="text-right">CBA</span>
        <span className="text-right">Cornell</span>
      </li>
      {rows.map((r) => (
        <li
          key={r.key}
          title={`${r.label}: CBA ${r.club === null ? "hidden" : `${r.club}%`}${r.cornell !== undefined ? `, Cornell ${r.cornell}%` : ""}`}
          className="grid grid-cols-[minmax(0,12rem)_1fr_4.5rem_4rem] items-center gap-3 rounded-md px-1.5 py-1 hover:bg-muted/60"
        >
          <span className="truncate text-sm">{r.label}</span>
          <span className="relative h-2 rounded-full bg-muted">
            {r.club !== null && (
              <span className="absolute inset-y-0 left-0 rounded-full bg-primary/80" style={{ width: `${r.club}%` }} />
            )}
            {r.cornell !== undefined && (
              <span
                aria-hidden
                className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground/70 ring-2 ring-card"
                style={{ left: `calc(${r.cornell}% - 1px)` }}
              />
            )}
          </span>
          <span className="text-right text-sm tabular-nums">
            {r.club === null ? (
              <span className="text-muted-foreground">&lt; 3</span>
            ) : (
              <>
                {r.club}%<span className="ml-1 text-xs text-muted-foreground">{countLabel(r)}</span>
              </>
            )}
          </span>
          <span className="text-right text-sm tabular-nums text-muted-foreground">
            {r.cornell !== undefined ? `${r.cornell}%` : "—"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function toRows(
  counts: Record<string, number | null>,
  total: number,
  labels: Record<string, string>,
  cornell: Record<string, number>,
  order: string[],
): Row[] {
  return order
    .filter((k) => k in counts && (counts[k] !== 0 || cornell[k] !== undefined))
    .map((k) => {
      const v = counts[k];
      return {
        key: k,
        label: labels[k] ?? k,
        count: v,
        club: v === null ? null : total ? Math.round((v / total) * 100) : 0,
        cornell: cornell[k],
      };
    });
}

const GENDER_ORDER = ["woman", "man", "non_binary", "self_describe", "prefer_not", "unknown"];
const RACE_ORDER = [
  "asian", "white", "hispanic", "black", "two_or_more", "international",
  "native_american", "pacific_islander", "mena", "unknown",
];

/** E-board-only. The API refuses everyone else, so this is never even fetched for them. */
export function DiversitySection() {
  const api = useApi();
  const { data } = useQuery<DemographicsSummary>({
    queryKey: ["demographics", "summary"],
    queryFn: () => api.get("/ops/v1/demographics/summary"),
    staleTime: 5 * 60 * 1000,
  });

  if (!data) return <Skeleton className="h-64 w-full rounded-xl" />;

  const { responded, active_members: active } = data;
  const enough = responded >= Math.max(5, Math.ceil(active / 2));
  const est = data.estimate;
  const manual = !!est.manual;
  const showEstimate = manual || !enough;
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  const genderLabels = { ...GENDER_LABELS, unknown: manual ? "Unsure" : "Unclear from name" } as Record<string, string>;
  // In the estimate, "unknown" means the name wasn't recognised, which isn't the
  // same thing as Cornell's "race unknown", so it gets its own label and no tick.
  // Groups that round to nobody are left out.
  const estRace = Object.fromEntries(Object.entries(est.race).filter(([, v]) => Math.round(v) > 0));
  const { unknown: _cornellUnknown, ...cornellKnown } = data.cornell.race;
  const gEst = toRows(est.gender, sum(est.gender), genderLabels, data.cornell.gender, GENDER_ORDER);
  const rEst = toRows(
    estRace, sum(est.race), { ...RACE_BUCKET_LABELS, unknown: manual ? "Unsure" : "Name not recognised" }, cornellKnown, RACE_ORDER,
  );
  const gSelf = toRows(data.gender, responded, GENDER_LABELS, data.cornell.gender, GENDER_ORDER);
  const rSelf = toRows(data.race, responded, RACE_BUCKET_LABELS, data.cornell.race, RACE_ORDER);

  const count = (r: Row) => (r.count === null ? "" : `${r.count}`);
  const approx = (r: Row) => (r.count === null ? "" : `~${Math.round(r.count)}`);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 font-display text-lg font-semibold tracking-tight">
            Diversity
            <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Lock className="h-3 w-3" /> E-board only
            </span>
          </h2>
          <p className="text-sm text-muted-foreground">
            {responded} of {active} active members have answered ({active ? Math.round((responded / active) * 100) : 0}%).
            Members add their own answers on their profile. Groups under {data.min_group} are hidden.
          </p>
        </div>
        <EstimateDialog estimate={est} active={active} />
      </div>

      {responded > 0 && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-foreground">Gender · self-reported</CardTitle></CardHeader>
            <CardContent><CompareList rows={gSelf} countLabel={count} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-foreground">Race / ethnicity · self-reported</CardTitle></CardHeader>
            <CardContent><CompareList rows={rSelf} countLabel={count} /></CardContent>
          </Card>
        </div>
      )}

      {showEstimate && (
        <>
          {!manual && (
            <p className="text-xs text-muted-foreground">
              Until at least half the club has answered, here is the one-time estimate from names. It is a rough
              guide: it can&apos;t tell Black from White surnames well and can&apos;t detect international students.
            </p>
          )}
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-foreground">Gender · estimated</CardTitle></CardHeader>
              <CardContent><CompareList rows={gEst} countLabel={approx} /></CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-foreground">Race / ethnicity · estimated</CardTitle></CardHeader>
              <CardContent><CompareList rows={rEst} countLabel={approx} /></CardContent>
            </Card>
          </div>
        </>
      )}

      <p className="text-[11px] text-muted-foreground">
        Tick = Cornell. {data.cornell.source}.{showEstimate && ` Estimate: ${est.source}.`}
      </p>
    </section>
  );
}
