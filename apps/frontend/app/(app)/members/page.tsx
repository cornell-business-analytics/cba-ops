"use client";

import { useState } from "react";
import { useAppSession } from "@/hooks/session-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Search, Plus, ChevronUp, ChevronDown, ChevronsUpDown, Plane, UserX } from "lucide-react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { createApi } from "@/lib/api";
import type { MembershipDetail, Cohort } from "@cba/types";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Page } from "@/components/layout/Page";

interface MemberCreate {
  email: string;
  name: string;
  cohortId: string;
  roleTitle: string;
  gradYear: string;
  major: string;
}

type SortField = "name" | "role" | "major" | "grad_year";
const ROLE_RANK: Record<string, number> = { eboard: 3, director: 2, pm: 1, member: 0 };

// Club position, using the same rule as the public team page: the website_role
// override wins, otherwise fall back to the account role.
type Position = "eboard" | "director" | "pm" | "analyst" | "hidden";
const POSITIONS: { value: Position; label: string }[] = [
  { value: "eboard", label: "E-Board" },
  { value: "director", label: "Director" },
  { value: "pm", label: "PM" },
  { value: "analyst", label: "Analyst" },
  { value: "hidden", label: "Hidden from site" },
];

function memberPosition(m: MembershipDetail): Position {
  const role = m.website_role || m.user_role;
  if (role === "eboard" || role === "director" || role === "pm" || role === "hidden") return role;
  if (role === "recruitment") return "director";
  return "analyst";
}

const AVATAR_PALETTE = [
  "bg-red-500", "bg-orange-500", "bg-amber-500", "bg-yellow-500",
  "bg-lime-600", "bg-green-600", "bg-teal-600", "bg-cyan-600",
  "bg-sky-500", "bg-emerald-600", "bg-indigo-600", "bg-violet-600",
  "bg-purple-600", "bg-fuchsia-600", "bg-pink-600", "bg-rose-600",
];

function avatarColor(name: string): string {
  return AVATAR_PALETTE[(name.charCodeAt(0) ?? 0) % AVATAR_PALETTE.length];
}

export default function MembersPage() {
  const session = useAppSession();
  const queryClient = useQueryClient();
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [cohortFilter, setCohortFilter] = useState<string>("all");
  const [positionFilter, setPositionFilter] = useState<Position | "all">("all");
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [addOpen, setAddOpen] = useState(false);
  const [cohortOpen, setCohortOpen] = useState(false);
  const [newSemester, setNewSemester] = useState({ term: "Fall", year: new Date().getFullYear().toString() });
  const [form, setForm] = useState<MemberCreate>({
    email: "",
    name: "",
    cohortId: "",
    roleTitle: "Analyst",
    gradYear: "",
    major: "",
  });

  const api = createApi(session?.accessToken);
  const canAdd = session?.role === "director" || session?.role === "eboard" || session?.role === "recruitment";

  const { data: members = [], isLoading } = useQuery<MembershipDetail[]>({
    queryKey: ["members"],
    queryFn: () => api.get("/ops/v1/members"),
    enabled: !!session?.accessToken,
  });

  const { data: cohorts = [] } = useQuery<Cohort[]>({
    queryKey: ["cohorts"],
    queryFn: () => api.get("/ops/v1/cohorts"),
    enabled: !!session?.accessToken,
  });

  const createCohort = useMutation({
    meta: { successMessage: "Cohort created" },
    mutationFn: () => api.post<Cohort>("/ops/v1/cohorts", { semester: `${newSemester.term} ${newSemester.year}` }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cohorts"] });
      setCohortOpen(false);
      setNewSemester({ term: "Fall", year: new Date().getFullYear().toString() });
    },
  });

  function parseSemesterOrder(semester: string): number {
    const [term, year] = semester.split(" ");
    return parseInt(year) * 10 + (term === "Fall" ? 1 : 0);
  }

  const sortedCohorts = [...cohorts].sort((a, b) => parseSemesterOrder(b.semester) - parseSemesterOrder(a.semester));

  const addMutation = useMutation({
    meta: { successMessage: "Member added", inlineError: true },
    mutationFn: () =>
      api.post<MembershipDetail>("/ops/v1/members/invite", {
        email: form.email.trim().toLowerCase(),
        name: form.name.trim(),
        cohort_id: form.cohortId || null,
        role_title: form.roleTitle,
        grad_year: form.gradYear || null,
        major: form.major || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members"] });
      setAddOpen(false);
      setForm({ email: "", name: "", cohortId: "", roleTitle: "Analyst", gradYear: "", major: "" });
    },
  });

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortField(field); setSortDir("asc"); }
  };

  const filtered = members
    .filter((m) => {
      const matchSearch =
        !search ||
        m.user_name.toLowerCase().includes(search.toLowerCase()) ||
        m.role_title.toLowerCase().includes(search.toLowerCase()) ||
        (m.major ?? "").toLowerCase().includes(search.toLowerCase());
      const matchCohort = cohortFilter === "all" || m.cohort_id === cohortFilter;
      const matchPosition = positionFilter === "all" || memberPosition(m) === positionFilter;
      return matchSearch && matchCohort && matchPosition;
    })
    .sort((a, b) => {
      if (!sortField) return 0;
      const dir = sortDir === "asc" ? 1 : -1;
      if (sortField === "role") {
        return dir * ((ROLE_RANK[b.user_role ?? "member"] ?? 0) - (ROLE_RANK[a.user_role ?? "member"] ?? 0));
      }
      const valA = sortField === "name" ? (a.user_name ?? "") : sortField === "major" ? (a.major ?? "") : (a.grad_year ?? "");
      const valB = sortField === "name" ? (b.user_name ?? "") : sortField === "major" ? (b.major ?? "") : (b.grad_year ?? "");
      return dir * valA.localeCompare(valB);
    });

  // Active members first; abroad and inactive members get their own sections below.
  const onCampus = filtered.filter((m) => m.is_active && !m.is_abroad);
  const abroad = filtered.filter((m) => m.is_active && m.is_abroad);
  const inactive = filtered.filter((m) => !m.is_active);

  const renderTable = (rows: MembershipDetail[], abroadView = false) => (
      <table className="w-full text-sm">
        <thead className="bg-muted/50 sticky top-0">
          <tr>
            {([
              { label: "Name", field: "name" as SortField },
              { label: "Role", field: "role" as SortField },
              { label: "Major", field: "major" as SortField },
              { label: "Grad Year", field: "grad_year" as SortField },
            ] as const).map(({ label, field }) => {
              const active = sortField === field;
              const Icon = active ? (sortDir === "asc" ? ChevronUp : ChevronDown) : ChevronsUpDown;
              return (
                <th key={field} className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  <button
                    onClick={() => handleSort(field)}
                    className="flex items-center gap-1 hover:text-foreground transition-colors"
                  >
                    {label}
                    <Icon className={`h-3 w-3 ${active ? "text-foreground" : "opacity-40"}`} />
                  </button>
                </th>
              );
            })}
            <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">{abroadView ? "Where" : "Status"}</th>
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((m) => {
            const initials = m.user_name?.charAt(0).toUpperCase() ?? "?";
            return (
              <tr
                key={m.id}
                className="hover:bg-muted/20 cursor-pointer transition-colors"
                onClick={() => router.push(`/members/${m.id}`)}
              >
                {/* Name + avatar */}
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    {m.headshot_url ? (
                      <Image
                        src={m.headshot_url}
                        alt={m.user_name}
                        width={28}
                        height={28}
                        className="rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-white text-xs font-semibold shrink-0 ${avatarColor(m.user_name ?? "")}`}
                      >
                        {initials}
                      </span>
                    )}
                    <span className="font-medium">{m.user_name}</span>
                  </div>
                </td>
                <td className="px-4 py-2.5">{m.role_title}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{m.major ?? "—"}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{m.grad_year ?? "—"}</td>
                <td className="px-4 py-2.5">
                  {abroadView ? (
                    <span className="text-muted-foreground">{m.abroad_location ?? "—"}</span>
                  ) : (
                    <Badge variant={m.is_active ? "success" : "outline"}>
                      {m.is_active ? "Active" : "Inactive"}
                    </Badge>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Button
                    asChild
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Link href={`/members/${m.id}`}>View profile</Link>
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
  );

  return (
    <Page width="wide">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Members</h1>
          <p className="text-sm text-muted-foreground">
            {members.filter((m) => m.is_active && !m.is_abroad).length} active
            {members.some((m) => m.is_active && m.is_abroad) && (
              <> · {members.filter((m) => m.is_active && m.is_abroad).length} abroad</>
            )}
            {members.filter((m) => !m.is_active).length > 0 && (
              <> · {members.filter((m) => !m.is_active).length} inactive</>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Cohort filter */}
          <div className="flex items-center gap-1">
            <Select value={cohortFilter} onValueChange={setCohortFilter}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="All cohorts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All cohorts</SelectItem>
                {sortedCohorts.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.semester}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {session?.role === "eboard" && (
              <Button size="sm" variant="outline" className="px-2" onClick={() => setCohortOpen(true)} title="New cohort">
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>

          {/* Position filter */}
          <Select value={positionFilter} onValueChange={(v) => setPositionFilter(v as Position | "all")}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder="All positions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All positions</SelectItem>
              {POSITIONS.map((p) => {
                const count = members.filter((m) => memberPosition(m) === p.value).length;
                if (p.value === "hidden" && count === 0) return null;
                return (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label} ({count})
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>

          {/* Search */}
          <div className="relative w-56">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Search name, role, major…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {canAdd && (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4 mr-1" />
              Add Member
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-xl border bg-card shadow-surface overflow-hidden">
        {isLoading ? (
          <SkeletonRows />
        ) : (
          renderTable(onCampus)
        )}
      </div>

      {!isLoading && abroad.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <Plane className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Abroad</h2>
            <span className="text-xs text-muted-foreground">{abroad.length}</span>
          </div>
          <div className="rounded-xl border bg-card shadow-surface overflow-hidden">{renderTable(abroad, true)}</div>
        </section>
      )}

      {!isLoading && inactive.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <UserX className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Inactive</h2>
            <span className="text-xs text-muted-foreground">{inactive.length}</span>
            <span className="text-xs text-muted-foreground">
              · Not on the public team page.{" "}
              <Link href="/alumni" className="underline hover:text-foreground">Graduates are in Alumni</Link>.
            </span>
          </div>
          <div className="rounded-xl border bg-card shadow-surface overflow-hidden opacity-80">{renderTable(inactive)}</div>
        </section>
      )}

      {/* Create cohort dialog */}
      <Dialog open={cohortOpen} onOpenChange={setCohortOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>New Cohort</DialogTitle>
          </DialogHeader>
          <div className="flex gap-2 py-2">
            <div className="space-y-1.5 flex-1">
              <Label>Term</Label>
              <Select value={newSemester.term} onValueChange={(v) => setNewSemester(s => ({ ...s, term: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Fall">Fall</SelectItem>
                  <SelectItem value="Spring">Spring</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 flex-1">
              <Label>Year</Label>
              <Input
                value={newSemester.year}
                onChange={(e) => setNewSemester(s => ({ ...s, year: e.target.value }))}
                placeholder="2025"
                maxLength={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCohortOpen(false)}>Cancel</Button>
            <Button
              onClick={() => createCohort.mutate()}
              disabled={!newSemester.year.trim() || createCohort.isPending}
              loading={createCohort.isPending}
            >
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Member</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Cornell Email</Label>
              <Input
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="netid@cornell.edu"
                type="email"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Name <span className="text-muted-foreground text-xs">(optional — updated when they log in)</span></Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="First Last"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Cohort <span className="text-muted-foreground text-xs">(optional)</span></Label>
              <Select value={form.cohortId} onValueChange={(v) => setForm((f) => ({ ...f, cohortId: v === "__none__" ? "" : v }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Select cohort…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No cohort</SelectItem>
                  {sortedCohorts.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.semester}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Role Title</Label>
              <Input
                value={form.roleTitle}
                onChange={(e) => setForm((f) => ({ ...f, roleTitle: e.target.value }))}
                placeholder="Analyst"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Grad Year</Label>
                <Input
                  value={form.gradYear}
                  onChange={(e) => setForm((f) => ({ ...f, gradYear: e.target.value }))}
                  placeholder="2026"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Major</Label>
                <Input
                  value={form.major}
                  onChange={(e) => setForm((f) => ({ ...f, major: e.target.value }))}
                  placeholder="Economics"
                />
              </div>
            </div>
          </div>
          {addMutation.isError && (
            <p className="text-xs text-destructive px-1">
              {(addMutation.error as Error)?.message ?? "Something went wrong"}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button
              onClick={() => addMutation.mutate()}
              disabled={!form.email.trim() || addMutation.isPending}
              loading={addMutation.isPending}
            >
              Add Member
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
