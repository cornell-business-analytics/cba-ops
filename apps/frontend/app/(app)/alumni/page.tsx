"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Download, ExternalLink, GraduationCap, Linkedin, Mail, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApi } from "@/hooks/use-api";
import { useAppSession } from "@/hooks/session-context";
import type { Alumnus, MembershipDetail } from "@cba/types";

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
    "current_company", "current_title", "location", "linkedin_url", "linkedin_checked_at", "notes",
  ];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

export default function AlumniPage() {
  const api = useApi();
  const session = useAppSession();
  const isEboard = session?.role === "eboard";
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [view, setView] = useState<"all" | "check" | "no_email">("all");
  const [company, setCompany] = useState<string | null>(null);
  const [selected, setSelected] = useState<Alumnus | null>(null);
  const [graduateOpen, setGraduateOpen] = useState(false);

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

  const q = search.trim().toLowerCase();
  const rows = alumni.filter(
    (a) =>
      (classFilter === "all" || a.grad_year === classFilter) &&
      (view === "all" || (view === "check" ? needsCheck(a) : !a.personal_email)) &&
      (!company || a.current_company === company) &&
      (!q ||
        [a.name, a.personal_email, a.cornell_email, a.current_company, a.current_title, a.location, a.last_role_title]
          .some((v) => (v ?? "").toLowerCase().includes(q))),
  );
  const reached = alumni.filter((a) => a.personal_email).length;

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <GraduationCap className="h-5 w-5" /> Alumni
          </h1>
          <p className="text-sm text-muted-foreground">
            {alumni.length} alumni · {reached} with a personal email · {toCheck} due a LinkedIn check.
            Internal only, never shown on the website.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
          </Button>
          {isEboard && (
            <Button size="sm" onClick={() => setGraduateOpen(true)}>
              <GraduationCap className="h-3.5 w-3.5 mr-1.5" /> Graduate a class
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search name, email, company, city…"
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
        <Select value={view} onValueChange={(v) => setView(v as typeof view)}>
          <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            <SelectItem value="check">Due a LinkedIn check ({toCheck})</SelectItem>
            <SelectItem value="no_email">No personal email ({alumni.length - reached})</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {employers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 text-xs text-muted-foreground mr-1">
            <Building2 className="h-3.5 w-3.5" /> Where they work
          </span>
          {employers.slice(0, 15).map(([name, n]) => (
            <button
              key={name}
              onClick={() => setCompany(company === name ? null : name)}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                company === name ? "bg-foreground text-background" : "bg-white hover:bg-muted"
              }`}
            >
              {name} <span className="opacity-60">{n}</span>
            </button>
          ))}
          {company && (
            <button className="text-xs text-muted-foreground underline ml-1" onClick={() => setCompany(null)}>
              clear
            </button>
          )}
        </div>
      )}

      <div className="rounded-lg border bg-white overflow-hidden">
        {isLoading ? (
          <div className="p-4"><SkeletonRows /></div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {alumni.length === 0
              ? isEboard
                ? "No alumni yet. Use “Graduate a class”, or “Move to alumni” on a member's profile."
                : "No alumni yet."
              : "No alumni match your filters."}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="text-left text-xs text-muted-foreground">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Class</th>
                <th className="px-4 py-2.5 font-medium">Works at</th>
                <th className="px-4 py-2.5 font-medium">LinkedIn</th>
                <th className="px-4 py-2.5 font-medium">Personal email</th>
                <th className="px-4 py-2.5 font-medium">Location</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((a) => {
                const s = contactStatus(a);
                return (
                  <tr key={a.id} className="hover:bg-muted/20 cursor-pointer" onClick={() => setSelected(a)}>
                    <td className="px-4 py-2.5 font-medium">
                      {a.name}
                      {a.last_role_title && (
                        <span className="block text-xs font-normal text-muted-foreground">{a.last_role_title}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{a.grad_year ?? "—"}</td>
                    <td className="px-4 py-2.5">
                      {job(a) || <span className="text-muted-foreground">—</span>}
                      {a.past_jobs.length > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          prev. {a.past_jobs[0].company ?? a.past_jobs[0].title}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <a
                        href={linkedinHref(a)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-xs text-sky-700 hover:underline"
                      >
                        <Linkedin className="h-3.5 w-3.5" />
                        {a.linkedin_url ? "Open" : "Find"}
                      </a>
                      <span className={`block text-xs ${needsCheck(a) ? "text-amber-600" : "text-muted-foreground"}`}>
                        checked {ago(a.linkedin_checked_at)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      {a.personal_email ? (
                        <a href={`mailto:${a.personal_email}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                          {a.personal_email}
                        </a>
                      ) : (
                        <Badge variant={s.variant}>{s.label}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{a.location ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <AlumnusDialog
          alum={alumni.find((a) => a.id === selected.id) ?? selected}
          canManage={isEboard}
          onClose={() => setSelected(null)}
        />
      )}
      {graduateOpen && <GraduateDialog onClose={() => setGraduateOpen(false)} />}
    </div>
  );
}

function AlumnusDialog({ alum, canManage, onClose }: { alum: Alumnus; canManage: boolean; onClose: () => void }) {
  const api = useApi();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    personal_email: alum.personal_email ?? "",
    current_company: alum.current_company ?? "",
    current_title: alum.current_title ?? "",
    location: alum.location ?? "",
    linkedin_url: alum.linkedin_url ?? "",
    notes: alum.notes ?? "",
  });
  const [confirm, setConfirm] = useState<"restore" | "delete" | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["alumni"] });

  const save = useMutation({
    meta: { successMessage: "Saved" },
    mutationFn: () =>
      api.patch<Alumnus>(`/ops/v1/alumni/${alum.id}`, Object.fromEntries(
        Object.entries(form).map(([k, v]) => [k, v.trim() || null]),
      )),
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
  const field = (key: keyof typeof form, label: string, placeholder = "") => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input value={form[key]} placeholder={placeholder} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{alum.name}</DialogTitle>
          <p className="text-xs text-muted-foreground">
            Class of {alum.grad_year ?? "?"} · {alum.last_role_title ?? "Member"} · {alum.cornell_email}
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
          {canManage && !alum.personal_email && (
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

        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">{field("personal_email", "Personal email", "name@gmail.com")}</div>
          {field("current_title", "Title")}
          {field("current_company", "Company")}
          {field("location", "Location", "New York, NY")}
          {field("linkedin_url", "LinkedIn URL", "linkedin.com/in/…")}
          <div className="col-span-2 space-y-1">
            <Label className="text-xs">Notes</Label>
            <Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>
        <p className="-mt-1 text-[11px] text-muted-foreground">
          Changing their title or company saves the old one to their work history and marks LinkedIn as checked.
        </p>

        {alum.past_jobs.length > 0 && (
          <div className="space-y-1 text-xs">
            <p className="font-medium">Work history</p>
            <ul className="space-y-0.5 text-muted-foreground">
              {alum.past_jobs.map((j, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{job(j) || "—"}</span>
                  <span className="shrink-0">until {new Date(j.ended_at).toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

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
                {alum.user_id && (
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
