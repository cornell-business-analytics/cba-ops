"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, CheckCircle2, Download, ExternalLink, FileSpreadsheet, Globe2, GraduationCap, Linkedin, Mail, MapPin, Plus, Search, Upload, X } from "lucide-react";
import dynamic from "next/dynamic";
import { placeLocation, US_STATES } from "@/lib/us-location";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton, SkeletonRows } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApi } from "@/hooks/use-api";
import { useAppSession } from "@/hooks/session-context";
import type { Alumnus, MembershipDetail } from "@cba/types";

// The map ships its own US outline data (~100 KB), so load it only when shown.
const AlumniMap = dynamic(() => import("@/components/alumni/AlumniMap"), {
  ssr: false,
  loading: () => <Skeleton className="aspect-[975/610] w-full" />,
});

const INDUSTRIES = [
  "Consulting", "Finance", "Quant trading", "Tech", "Data science", "Product", "Healthcare",
  "Consumer", "Government", "Startup", "Grad school", "Other",
];

function contactStatus(a: Alumnus): { label: string; variant: "success" | "warning" | "destructive" | "outline" } {
  if (a.personal_email) return { label: "Personal email on file", variant: "success" };
  if (a.invite_error) return { label: "Email failed", variant: "destructive" };
  if (a.invite_sent_at) return { label: "Waiting for reply", variant: "warning" };
  return { label: "Not emailed", variant: "outline" };
}

const STALE_DAYS = 180;

function daysSince(iso: string | null): number | null {
  return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : null;
}

function ago(iso: string | null): string {
  const d = daysSince(iso);
  if (d === null) return "never";
  if (d < 1) return "today";
  if (d < 30) return `${d}d ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${(d / 365).toFixed(1).replace(/\.0$/, "")}y ago`;
}

function needsCheck(a: Alumnus): boolean {
  const d = daysSince(a.linkedin_checked_at);
  return d === null || d > STALE_DAYS;
}

function job(a: { current_title?: string | null; current_company?: string | null; title?: string | null; company?: string | null }): string {
  const title = a.current_title ?? a.title;
  const company = a.current_company ?? a.company;
  return [title, company].filter(Boolean).join(" @ ");
}

/** Their profile if we have it, otherwise a LinkedIn people search for them. */
function linkedinHref(a: Alumnus): string {
  return (
    a.linkedin_url ??
    `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${a.name} Cornell`)}`
  );
}

function toCsv(rows: Alumnus[]): string {
  const cols: (keyof Alumnus)[] = [
    "name", "grad_year", "personal_email", "cornell_email", "last_role_title", "major",
    "current_company", "current_title", "current_industry", "location", "linkedin_url", "linkedin_checked_at", "notes",
  ];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const past = (r: Alumnus) => r.past_jobs.map((j) => job(j)).filter(Boolean).join("; ");
  return [
    [...cols, "past_companies"].join(","),
    ...rows.map((r) => [...cols.map((c) => esc(r[c])), esc(past(r))].join(",")),
  ].join("\n");
}

const AVATAR_PALETTE = [
  "bg-rose-500", "bg-orange-500", "bg-amber-500", "bg-lime-600", "bg-emerald-600",
  "bg-teal-600", "bg-sky-600", "bg-indigo-600", "bg-violet-600", "bg-fuchsia-600",
];

function Avatar({ name }: { name: string }) {
  const initials = name.split(" ").map((n) => n[0]).slice(0, 2).join("").toUpperCase();
  const color = AVATAR_PALETTE[(name.charCodeAt(0) + name.length) % AVATAR_PALETTE.length];
  return (
    <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white ${color}`}>
      {initials}
    </span>
  );
}

function Stat({
  label, value, hint, onClick, active,
}: { label: string; value: React.ReactNode; hint?: React.ReactNode; onClick?: () => void; active?: boolean }) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      onClick={onClick}
      className={`rounded-lg border bg-white px-4 py-3 text-left transition-colors ${
        onClick ? "hover:border-foreground/30" : ""
      } ${active ? "border-foreground/40 ring-1 ring-foreground/10" : ""}`}
    >
      <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">{label}</p>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </Comp>
  );
}

export default function AlumniPage() {
  const api = useApi();
  const session = useAppSession();
  const isEboard = session?.role === "eboard";
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [view, setView] = useState<"all" | "check" | "no_email">("all");
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [company, setCompany] = useState<string | null>(null);
  const [industry, setIndustry] = useState("all");
  const [place, setPlace] = useState<string | null>(null); // a US state code, "abroad", or "unknown"
  const [selected, setSelected] = useState<Alumnus | null>(null);
  const [graduateOpen, setGraduateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const { data: alumni = [], isLoading } = useQuery<Alumnus[]>({
    queryKey: ["alumni"],
    queryFn: () => api.get("/ops/v1/alumni"),
    enabled: !!session?.accessToken,
  });

  const classes = useMemo(
    () => [...new Set(alumni.map((a) => a.grad_year).filter(Boolean) as string[])].sort().reverse(),
    [alumni],
  );

  // Where alumni work, most common first.
  const employers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of alumni) if (a.current_company) counts.set(a.current_company, (counts.get(a.current_company) ?? 0) + 1);
    return [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  }, [alumni]);
  const toCheck = alumni.filter(needsCheck).length;
  const industries = useMemo(
    () => [...new Set(alumni.map((a) => a.current_industry).filter(Boolean) as string[])].sort(),
    [alumni],
  );

  // Where they live: per US state, plus outside the US and unknown.
  const places = useMemo(() => {
    const byState: Record<string, number> = {};
    const abroad: Record<string, number> = {};
    let unknown = 0;
    const keyOf = new Map<string, string>();
    for (const a of alumni) {
      const p = placeLocation(a.location);
      if (p.kind === "us") {
        byState[p.state] = (byState[p.state] ?? 0) + 1;
        keyOf.set(a.id, p.state);
      } else if (p.kind === "abroad") {
        abroad[p.place] = (abroad[p.place] ?? 0) + 1;
        keyOf.set(a.id, "abroad");
      } else {
        unknown += 1;
        keyOf.set(a.id, "unknown");
      }
    }
    const topStates = Object.entries(byState).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
    const abroadList = Object.entries(abroad).sort((x, y) => y[1] - x[1]);
    return { byState, topStates, abroadList, abroadTotal: abroadList.reduce((n, [, c]) => n + c, 0), unknown, keyOf };
  }, [alumni]);
  const reached = alumni.filter((a) => a.personal_email).length;
  const employed = alumni.filter((a) => a.current_company).length;

  const q = search.trim().toLowerCase();
  const rows = alumni.filter(
    (a) =>
      (classFilter === "all" || a.grad_year === classFilter) &&
      (view === "all" || (view === "check" ? needsCheck(a) : !a.personal_email)) &&
      (!company || a.current_company === company) &&
      (industry === "all" || a.current_industry === industry) &&
      (!place || places.keyOf.get(a.id) === place) &&
      (!q ||
        [a.name, a.personal_email, a.cornell_email, a.current_company, a.current_title, a.location, a.last_role_title]
          .some((v) => (v ?? "").toLowerCase().includes(q))),
  );
  const qc = useQueryClient();
  const bulkChecked = useMutation({
    mutationFn: (ids: string[]) => api.post<{ updated: number }>("/ops/v1/alumni/linkedin-checked", { ids }),
    onSuccess: async (r) => {
      toast.success(`Marked ${r.updated} LinkedIn${r.updated === 1 ? "" : "s"} as checked`);
      setConfirmBulk(false);
      await qc.invalidateQueries({ queryKey: ["alumni"] });
    },
  });
  const filtering = !!q || classFilter !== "all" || view !== "all" || !!company || industry !== "all" || !!place;

  function exportCsv() {
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cba-alumni${classFilter === "all" ? "" : `-${classFilter}`}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Alumni</h1>
          <p className="text-sm text-muted-foreground">
            Where CBA alumni are now and how to reach them. Internal only, never on the website.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export
          </Button>
          {isEboard && (
            <>
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="h-3.5 w-3.5 mr-1.5" /> Import CSV
              </Button>
              <Button size="sm" onClick={() => setGraduateOpen(true)}>
                <GraduationCap className="h-3.5 w-3.5 mr-1.5" /> Graduate a class
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Alumni"
          value={isLoading ? <Skeleton className="h-8 w-12" /> : alumni.length}
          hint={classes.length ? `Classes of ${classes[classes.length - 1]}–${classes[0]}` : "No one yet"}
        />
        <Stat
          label="Personal emails"
          value={isLoading ? <Skeleton className="h-8 w-16" /> : reached}
          hint="Everyone else: reach out on LinkedIn"
          onClick={() => setView(view === "no_email" ? "all" : "no_email")}
          active={view === "no_email"}
        />
        <Stat
          label="LinkedIn check due"
          value={isLoading ? <Skeleton className="h-8 w-10" /> : <span className={toCheck ? "text-amber-600" : ""}>{toCheck}</span>}
          hint={`Not checked in ${STALE_DAYS / 30}+ months`}
          onClick={() => setView(view === "check" ? "all" : "check")}
          active={view === "check"}
        />
        <Stat
          label="Top employer"
          value={isLoading ? <Skeleton className="h-8 w-24" /> : <span className="block truncate text-lg leading-8">{employers[0]?.[0] ?? "—"}</span>}
          hint={employers.length ? `${employed} with a job on file · ${employers.length} companies` : "No jobs on file yet"}
        />
      </div>

      {/* Where they live */}
      {!isLoading && alumni.length > 0 && (
        <div className="grid gap-4 rounded-lg border bg-white p-4 lg:grid-cols-[minmax(0,560px)_1fr]">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
              Where they live
            </p>
            <AlumniMap counts={places.byState} selected={place && place.length === 2 ? place : null} onSelect={setPlace} />
          </div>
          <div className="space-y-4 text-sm lg:border-l lg:pl-4">
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">Top states</p>
              {places.topStates.length === 0 ? (
                <p className="text-xs text-muted-foreground">No US locations yet.</p>
              ) : (
                <ul className="space-y-0.5">
                  {places.topStates.slice(0, 8).map(([code, n]) => (
                    <li key={code}>
                      <button
                        onClick={() => setPlace(place === code ? null : code)}
                        className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left transition-colors hover:bg-muted ${place === code ? "bg-muted font-medium" : ""}`}
                      >
                        <span className="flex-1 truncate">{US_STATES[code]}</span>
                        <span className="h-1.5 rounded-full bg-[#2f9558]" style={{ width: `${(n / places.topStates[0][1]) * 64}px` }} />
                        <span className="w-6 text-right tabular-nums text-muted-foreground">{n}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {places.abroadTotal > 0 && (
              <div>
                <button
                  onClick={() => setPlace(place === "abroad" ? null : "abroad")}
                  className={`mb-1 flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted ${place === "abroad" ? "bg-muted" : ""}`}
                >
                  <Globe2 className="h-3.5 w-3.5" /> Outside the US
                  <span className="ml-auto tabular-nums">{places.abroadTotal}</span>
                </button>
                <p className="px-1.5 text-xs text-muted-foreground">
                  {places.abroadList.slice(0, 5).map(([p, n]) => `${p}${n > 1 ? ` (${n})` : ""}`).join(" · ")}
                </p>
              </div>
            )}
            {places.unknown > 0 && (
              <button
                onClick={() => setPlace(place === "unknown" ? null : "unknown")}
                className={`flex w-full items-center rounded px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted ${place === "unknown" ? "bg-muted" : ""}`}
              >
                No location yet <span className="ml-auto tabular-nums">{places.unknown}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search name, company, city…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={classFilter} onValueChange={setClassFilter}>
          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All classes</SelectItem>
            {classes.map((c) => <SelectItem key={c} value={c}>Class of {c}</SelectItem>)}
          </SelectContent>
        </Select>
        {industries.length > 0 && (
          <Select value={industry} onValueChange={setIndustry}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All industries</SelectItem>
              {industries.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {place && (
          <button
            onClick={() => setPlace(null)}
            className="inline-flex items-center gap-1 rounded-full border bg-foreground px-2.5 py-1 text-xs text-background"
          >
            <MapPin className="h-3 w-3" />
            {place === "abroad" ? "Outside the US" : place === "unknown" ? "No location" : US_STATES[place]}
            <X className="h-3 w-3 opacity-70" />
          </button>
        )}
        <div className="flex rounded-md border bg-white p-0.5 text-xs">
          {([
            ["all", "Everyone"],
            ["check", `Check due · ${toCheck}`],
            ["no_email", `No email · ${alumni.length - reached}`],
          ] as const).map(([v, label]) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`rounded px-2.5 py-1.5 transition-colors ${
                view === v ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "check" && rows.length > 0 && (
          confirmBulk ? (
            <span className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Mark all {rows.length} shown as checked today?</span>
              <Button size="sm" className="h-7" loading={bulkChecked.isPending} onClick={() => bulkChecked.mutate(rows.map((a) => a.id))}>
                Yes, mark checked
              </Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setConfirmBulk(false)}>Cancel</Button>
            </span>
          ) : (
            <Button size="sm" variant="outline" className="h-8" onClick={() => setConfirmBulk(true)}>
              <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> Mark all {rows.length} as checked
            </Button>
          )
        )}
        {filtering && (
          <button
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => { setSearch(""); setClassFilter("all"); setView("all"); setCompany(null); setIndustry("all"); setPlace(null); }}
          >
            Clear filters
          </button>
        )}
      </div>

      {employers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 text-xs text-muted-foreground mr-1">
            <Building2 className="h-3.5 w-3.5" /> Where they work
          </span>
          {employers.slice(0, 10).map(([name, n]) => (
            <button
              key={name}
              onClick={() => setCompany(company === name ? null : name)}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                company === name ? "border-foreground bg-foreground text-background" : "bg-white hover:bg-muted"
              }`}
            >
              {name} <span className="opacity-60 tabular-nums">{n}</span>
            </button>
          ))}
        </div>
      )}

      {/* Table */}
      <div className="rounded-lg border bg-white overflow-hidden">
        {isLoading ? (
          <div className="p-4"><SkeletonRows /></div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <GraduationCap className="h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">{alumni.length === 0 ? "No alumni yet" : "No one matches these filters"}</p>
            {alumni.length === 0 && isEboard && (
              <p className="max-w-sm text-xs text-muted-foreground">
                Graduate a class, use “Move to alumni” on a member&apos;s profile, or import an existing spreadsheet.
              </p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="text-left text-xs text-muted-foreground whitespace-nowrap">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-2.5 py-2.5 font-medium">Class</th>
                <th className="px-2.5 py-2.5 font-medium">Major</th>
                <th className="px-2.5 py-2.5 font-medium">Current role</th>
                <th className="px-2.5 py-2.5 font-medium">Industry</th>
                <th className="px-2.5 py-2.5 font-medium">Location</th>
                <th className="px-2.5 py-2.5 font-medium">Past companies</th>
                <th className="px-2.5 py-2.5 font-medium">Personal email</th>
                <th className="px-2.5 py-2.5 font-medium">LinkedIn</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((a) => {
                const s = contactStatus(a);
                const stale = needsCheck(a);
                return (
                  <tr key={a.id} className="group cursor-pointer transition-colors hover:bg-muted/30" onClick={() => setSelected(a)}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={a.name} />
                        <div className="min-w-0">
                          <p className="whitespace-nowrap font-medium leading-tight">{a.name}</p>
                          <p className="truncate text-xs text-muted-foreground">{a.last_role_title ?? "Member"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-3 tabular-nums text-muted-foreground">{a.grad_year ?? "—"}</td>
                    <td className="px-2.5 py-3 text-muted-foreground max-w-[10rem] truncate" title={a.major ?? undefined}>{a.major ?? "—"}</td>
                    <td className="px-2.5 py-3 min-w-[11rem]">
                      {a.current_company || a.current_title ? (
                        <div className="min-w-0">
                          <p className="font-medium leading-tight">{a.current_company ?? "—"}</p>
                          <p className="truncate text-xs text-muted-foreground">{a.current_title ?? "\u00a0"}</p>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Unknown</span>
                      )}
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      {a.current_industry ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{a.current_industry}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap text-muted-foreground">{a.location ?? "—"}</td>
                    <td className="px-2.5 py-3 text-xs text-muted-foreground max-w-[12rem]">
                      {a.past_jobs.length ? (
                        <span className="line-clamp-2" title={a.past_jobs.map((j) => job(j)).join(", ")}>
                          {a.past_jobs.map((j) => j.company ?? j.title).filter(Boolean).join(", ")}
                        </span>
                      ) : "—"}
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      {a.personal_email ? (
                        <a
                          href={`mailto:${a.personal_email}`}
                          className="block max-w-[13rem] truncate text-sm hover:underline"
                          title={a.personal_email}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {a.personal_email}
                        </a>
                      ) : (
                        <Badge variant={s.variant}>{s.label}</Badge>
                      )}
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <a
                          href={linkedinHref(a)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title={a.linkedin_url ? "Open LinkedIn profile" : "Search LinkedIn for them"}
                          className={`inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-xs transition-colors ${
                            a.linkedin_url
                              ? "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100"
                              : "text-muted-foreground hover:bg-muted"
                          }`}
                        >
                          {a.linkedin_url ? <Linkedin className="h-3.5 w-3.5" /> : <Search className="h-3 w-3" />}
                          {!a.linkedin_url && "Find"}
                        </a>
                        <span
                          className={`flex items-center gap-1 text-xs ${stale ? "text-amber-600" : "text-muted-foreground"}`}
                          title={`LinkedIn last checked ${ago(a.linkedin_checked_at)}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${stale ? "bg-amber-500" : "bg-emerald-500"}`} />
                          {a.linkedin_checked_at ? ago(a.linkedin_checked_at).replace(" ago", "") : "never"}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>
      {!isLoading && rows.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Showing {rows.length} of {alumni.length}. Click someone to update their details.
        </p>
      )}

      {selected && (
        <AlumnusDialog
          alum={alumni.find((a) => a.id === selected.id) ?? selected}
          canManage={isEboard}
          onClose={() => setSelected(null)}
        />
      )}
      {graduateOpen && <GraduateDialog onClose={() => setGraduateOpen(false)} />}
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function AlumnusDialog({ alum, canManage, onClose }: { alum: Alumnus; canManage: boolean; onClose: () => void }) {
  const api = useApi();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    personal_email: alum.personal_email ?? "",
    grad_year: alum.grad_year ?? "",
    major: alum.major ?? "",
    current_company: alum.current_company ?? "",
    current_title: alum.current_title ?? "",
    current_industry: alum.current_industry ?? "",
    location: alum.location ?? "",
    linkedin_url: alum.linkedin_url ?? "",
    notes: alum.notes ?? "",
  });
  const [pastJobs, setPastJobs] = useState(
    alum.past_jobs.map((j) => ({ company: j.company ?? "", title: j.title ?? "" })),
  );
  const [confirm, setConfirm] = useState<"restore" | "delete" | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["alumni"] });

  const save = useMutation({
    meta: { successMessage: "Saved" },
    mutationFn: () =>
      api.patch<Alumnus>(`/ops/v1/alumni/${alum.id}`, {
        ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null])),
        past_jobs: pastJobs
          .map((j) => ({ company: j.company.trim() || null, title: j.title.trim() || null }))
          .filter((j) => j.company || j.title),
      }),
    onSuccess: async () => { await refresh(); onClose(); },
  });
  const resend = useMutation({
    mutationFn: () => api.post<Alumnus>(`/ops/v1/alumni/${alum.id}/resend`, {}),
    onSuccess: (a) => {
      if (a.invite_error) toast.error("Email couldn't be sent", { description: a.invite_error });
      else toast.success(`Email sent to ${a.cornell_email}`);
      return refresh();
    },
  });
  const checked = useMutation({
    meta: { successMessage: "Marked as checked" },
    mutationFn: () => api.post<Alumnus>(`/ops/v1/alumni/${alum.id}/linkedin-checked`, {}),
    onSuccess: refresh,
  });
  const restore = useMutation({
    meta: { successMessage: `${alum.name} is a member again` },
    mutationFn: () => api.post(`/ops/v1/alumni/${alum.id}/restore`, {}),
    onSuccess: async () => {
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["members"] })]);
      onClose();
    },
  });
  const remove = useMutation({
    meta: { successMessage: "Removed from alumni" },
    mutationFn: () => api.delete(`/ops/v1/alumni/${alum.id}`),
    onSuccess: async () => { await refresh(); onClose(); },
  });

  const s = contactStatus(alum);
  const field = (key: keyof typeof form, label: string, placeholder = "", list?: string) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input value={form[key]} placeholder={placeholder} list={list} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{alum.name}</DialogTitle>
          <p className="text-xs text-muted-foreground">
            {[alum.grad_year && `Class of ${alum.grad_year}`, alum.last_role_title, alum.cornell_email].filter(Boolean).join(" · ")}
          </p>
        </DialogHeader>

        <div className="rounded-md bg-muted/40 p-3 text-xs flex items-center justify-between gap-3">
          <div className="space-y-0.5">
            <Badge variant={s.variant}>{s.label}</Badge>
            {alum.invite_error && <p className="text-destructive">{alum.invite_error}</p>}
            {alum.invite_sent_at && !alum.personal_email && (
              <p className="text-muted-foreground">
                Asked on {new Date(alum.invite_sent_at).toLocaleDateString()}
              </p>
            )}
          </div>
          {canManage && !alum.personal_email && alum.cornell_email && (
            <Button size="sm" variant="outline" loading={resend.isPending} onClick={() => resend.mutate()}>
              <Mail className="h-3.5 w-3.5 mr-1.5" /> {alum.invite_sent_at || alum.invite_error ? "Resend email" : "Send email"}
            </Button>
          )}
        </div>

        <div className="rounded-md border p-3 flex items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-medium flex items-center gap-1.5">
              <Linkedin className="h-3.5 w-3.5 text-sky-700" /> LinkedIn
            </p>
            <p className={needsCheck(alum) ? "text-amber-600" : "text-muted-foreground"}>
              Last checked {ago(alum.linkedin_checked_at)}
              {alum.work_updated_at && <> · job updated {ago(alum.work_updated_at)}</>}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button asChild size="sm" variant="outline">
              <a href={linkedinHref(alum)} target="_blank" rel="noopener noreferrer">
                {alum.linkedin_url ? "Open profile" : "Search LinkedIn"} <ExternalLink className="h-3 w-3 ml-1" />
              </a>
            </Button>
            <Button size="sm" variant="outline" loading={checked.isPending} onClick={() => checked.mutate()}>
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Still accurate
            </Button>
          </div>
        </div>

        <datalist id="industry-options">
          {INDUSTRIES.map((i) => <option key={i} value={i} />)}
        </datalist>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">{field("personal_email", "Personal email", "name@gmail.com")}</div>
          {field("grad_year", "Grad year", "2026")}
          <div className="col-span-3">{field("major", "Major")}</div>
          {field("current_title", "Current role", "Analyst")}
          {field("current_company", "Current company")}
          {field("current_industry", "Industry", "Consulting", "industry-options")}
          {field("location", "Location", "New York, NY")}
          <div className="col-span-2">{field("linkedin_url", "LinkedIn URL", "linkedin.com/in/…")}</div>
        </div>
        <p className="text-[11px] leading-snug text-muted-foreground">
          Changing their role or company moves the old one into past companies and marks LinkedIn as checked.
        </p>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Past companies <span className="font-normal text-muted-foreground">(most recent first)</span></Label>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setPastJobs([...pastJobs, { company: "", title: "" }])}
            >
              <Plus className="h-3 w-3" /> Add
            </button>
          </div>
          {pastJobs.length === 0 ? (
            <p className="text-xs text-muted-foreground">None yet.</p>
          ) : (
            pastJobs.map((j, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  className="h-8 text-sm"
                  placeholder="Company"
                  value={j.company}
                  onChange={(e) => setPastJobs(pastJobs.map((x, k) => (k === i ? { ...x, company: e.target.value } : x)))}
                />
                <Input
                  className="h-8 text-sm"
                  placeholder="Role (optional)"
                  value={j.title}
                  onChange={(e) => setPastJobs(pastJobs.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))}
                />
                <button
                  type="button"
                  aria-label="Remove"
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => setPastJobs(pastJobs.filter((_, k) => k !== i))}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Notes</Label>
          <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </div>

        {canManage && (
          <div className="border-t pt-3 text-xs">
            {confirm ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  {confirm === "restore"
                    ? "Make them an active member again (restores their login and team-page spot)?"
                    : "Permanently remove them from the alumni database?"}
                </span>
                <div className="flex gap-2 shrink-0">
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
                  <Button
                    size="sm"
                    variant={confirm === "delete" ? "destructive" : "default"}
                    loading={restore.isPending || remove.isPending}
                    onClick={() => (confirm === "restore" ? restore.mutate() : remove.mutate())}
                  >
                    {confirm === "restore" ? "Yes, restore" : "Yes, remove"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-3">
                {alum.user_id && alum.membership_id && (
                  <button className="text-muted-foreground hover:text-foreground underline" onClick={() => setConfirm("restore")}>
                    Moved by mistake? Restore as member
                  </button>
                )}
                <button className="text-destructive/80 hover:text-destructive underline ml-auto" onClick={() => setConfirm("delete")}>
                  Remove from alumni
                </button>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GraduateDialog({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const qc = useQueryClient();
  const session = useAppSession();
  const { data: members = [], isLoading } = useQuery<MembershipDetail[]>({
    queryKey: ["members"],
    queryFn: () => api.get("/ops/v1/members"),
    enabled: !!session?.accessToken,
  });
  const active = members.filter((m) => m.is_active);
  const years = [...new Set(active.map((m) => m.grad_year).filter(Boolean) as string[])].sort();
  const [year, setYear] = useState<string>("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sendEmail, setSendEmail] = useState(true);

  useEffect(() => {
    if (!year && years.length) setYear(years[0]);
  }, [year, years]);
  const inClass = active
    .filter((m) => m.grad_year === year)
    .sort((a, b) => a.user_name.localeCompare(b.user_name));
  useEffect(() => {
    setPicked(new Set(inClass.map((m) => m.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, members.length]);

  const graduate = useMutation({
    mutationFn: () =>
      api.post<Alumnus[]>("/ops/v1/alumni/graduate", { membership_ids: [...picked], send_email: sendEmail }),
    onSuccess: async (created) => {
      const failed = created.filter((a) => a.invite_error).length;
      if (failed) {
        toast.warning(`${created.length} moved to alumni. ${failed} email${failed === 1 ? "" : "s"} couldn't be sent; open them to resend.`);
      } else {
        toast.success(`${created.length} moved to alumni${sendEmail ? " and emailed" : ""}`);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["alumni"] }),
        qc.invalidateQueries({ queryKey: ["members"] }),
      ]);
      onClose();
    },
  });

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Graduate a class</DialogTitle>
          <p className="text-xs text-muted-foreground">
            Moves the selected members to alumni. They leave the public team page and lose ops-tool
            access. Each one can be restored later.
          </p>
        </DialogHeader>

        <div className="flex items-center gap-3">
          <Label className="text-xs shrink-0">Grad year</Label>
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="w-32 h-8"><SelectValue placeholder="Pick" /></SelectTrigger>
            <SelectContent>
              {years.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="max-h-64 overflow-y-auto rounded-md border divide-y">
          {isLoading ? (
            <div className="p-3"><SkeletonRows /></div>
          ) : inClass.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted-foreground">No active members with that grad year.</p>
          ) : (
            inClass.map((m) => (
              <label key={m.id} className="flex items-center gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-muted/30">
                <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} />
                <span className="font-medium">{m.user_name}</span>
                <span className="text-xs text-muted-foreground ml-auto">{m.role_title}</span>
              </label>
            ))
          )}
        </div>

        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
          <span>
            Email each of them at their Cornell address asking for a personal email, so we can stay in
            touch. Sent from cornellbusinessanalytics@gmail.com.
          </span>
        </label>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={picked.size === 0} loading={graduate.isPending} onClick={() => graduate.mutate()}>
            Move {picked.size} to alumni
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type PreviewRow = Omit<Alumnus, "id" | "user_id" | "membership_id" | "headshot_url" | "graduated_at" | "responded_at" |
  "invite_sent_at" | "invite_error" | "work_updated_at" | "linkedin_checked_at" | "past_jobs"> & {
  past_jobs: { company: string | null; title: string | null }[];
  duplicate_of: string | null;
  duplicate_name: string | null;
};

const IMPORT_FIELDS = [
  "name", "cornell_email", "personal_email", "grad_year", "last_role_title", "major",
  "current_company", "current_title", "current_industry", "location", "linkedin_url", "notes", "past_jobs",
] as const;

function ImportDialog({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const qc = useQueryClient();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<{ rows: PreviewRow[]; warnings: string[] } | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const read = useMutation({
    meta: { inlineError: true },
    mutationFn: (csv_text: string) =>
      api.post<{ rows: PreviewRow[]; warnings: string[] }>("/ops/v1/alumni/import/preview", { csv_text }),
    onSuccess: (data) => {
      setPreview(data);
      setPicked(new Set(data.rows.flatMap((r, i) => (r.duplicate_of ? [] : [i]))));
    },
  });
  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: () =>
      api.post<Alumnus[]>("/ops/v1/alumni/import", {
        rows: [...picked].sort((a, b) => a - b).map((i) =>
          Object.fromEntries(IMPORT_FIELDS.map((f) => [f, preview!.rows[i][f]])),
        ),
      }),
    onSuccess: async (created) => {
      toast.success(`Added ${created.length} alumni`);
      await qc.invalidateQueries({ queryKey: ["alumni"] });
      onClose();
    },
  });

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 400_000) {
      toast.error("That file is over 400 KB. Split it into smaller CSVs.");
      return;
    }
    const text = await f.text();
    setFile({ name: f.name, text });
    setPreview(null);
    read.mutate(text);
  }

  const toggle = (i: number) => {
    const next = new Set(picked);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setPicked(next);
  };
  const dupes = preview?.rows.filter((r) => r.duplicate_of).length ?? 0;
  const error = (read.error ?? save.error) as Error | null;

  return (
    <Dialog open onOpenChange={(o) => !o && !read.isPending && !save.isPending && onClose()}>
      <DialogContent className={preview ? "max-w-4xl" : "max-w-lg"}>
        <DialogHeader>
          <DialogTitle>Import alumni from a spreadsheet</DialogTitle>
          <p className="text-xs text-muted-foreground">
            Any CSV works, whatever the columns are called. Claude reads it and pulls out each person; you
            review everything before it&apos;s saved. Nobody is emailed.
          </p>
        </DialogHeader>

        {!preview && (
          <label
            className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors hover:bg-muted/40 ${
              read.isPending ? "pointer-events-none opacity-80" : ""
            }`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
          >
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            {read.isPending ? (
              <>
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground" />
                <p className="text-sm font-medium">Claude is reading {file?.name}…</p>
                <p className="text-xs text-muted-foreground">This can take up to a minute for big sheets.</p>
              </>
            ) : (
              <>
                <FileSpreadsheet className="h-8 w-8 text-muted-foreground" />
                <p className="text-sm font-medium">{file ? `Try again with ${file.name}, or pick another file` : "Drop a CSV here or click to choose"}</p>
                <p className="text-xs text-muted-foreground">Export from Google Sheets or Excel as .csv · up to 400 KB</p>
              </>
            )}
          </label>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{error.message}</p>}

        {preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="font-medium">{file?.name}</span>
              <span className="text-muted-foreground">{preview.rows.length} people found</span>
              {dupes > 0 && <span className="text-amber-700">{dupes} already in Alumni (unticked)</span>}
              <button className="ml-auto text-muted-foreground underline" onClick={() => { setPreview(null); setFile(null); }}>
                Use a different file
              </button>
            </div>
            {preview.warnings.length > 0 && (
              <ul className="space-y-0.5 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {preview.warnings.map((w, i) => (
                  <li key={i} className="flex gap-1.5"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}</li>
                ))}
              </ul>
            )}
            <div className="max-h-[50vh] overflow-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                  <tr className="text-left text-muted-foreground">
                    <th className="w-8 px-3 py-2">
                      <input
                        type="checkbox"
                        checked={picked.size === preview.rows.length}
                        onChange={(e) => setPicked(new Set(e.target.checked ? preview.rows.map((_, i) => i) : []))}
                      />
                    </th>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Class</th>
                    <th className="px-3 py-2 font-medium">Emails</th>
                    <th className="px-3 py-2 font-medium">Works at</th>
                    <th className="px-3 py-2 font-medium">Industry</th>
                    <th className="px-3 py-2 font-medium">Location</th>
                    <th className="px-3 py-2 font-medium">Past companies</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {preview.rows.map((r, i) => (
                    <tr key={i} className={`cursor-pointer hover:bg-muted/30 ${picked.has(i) ? "" : "opacity-50"}`} onClick={() => toggle(i)}>
                      <td className="px-3 py-2"><input type="checkbox" checked={picked.has(i)} readOnly /></td>
                      <td className="px-3 py-2 font-medium">
                        {r.name}
                        {r.duplicate_of && (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-normal text-amber-800">
                            already added
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{r.grad_year ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {[r.personal_email, r.cornell_email].filter(Boolean).join(", ") || "—"}
                      </td>
                      <td className="px-3 py-2">{job(r) || <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-3 py-2 text-muted-foreground">{r.current_industry ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">{r.location ?? "—"}</td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {r.past_jobs.map((j) => j.company ?? j.title).filter(Boolean).join(", ") || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={read.isPending || save.isPending}>Cancel</Button>
          {preview && (
            <Button disabled={picked.size === 0} loading={save.isPending} onClick={() => save.mutate()}>
              Add {picked.size} to alumni
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
