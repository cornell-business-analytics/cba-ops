"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, GraduationCap, Linkedin, Mail, Search } from "lucide-react";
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

function toCsv(rows: Alumnus[]): string {
  const cols: (keyof Alumnus)[] = [
    "name", "grad_year", "personal_email", "cornell_email", "last_role_title", "major",
    "current_company", "current_title", "location", "linkedin_url", "notes",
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

  const q = search.trim().toLowerCase();
  const rows = alumni.filter(
    (a) =>
      (classFilter === "all" || a.grad_year === classFilter) &&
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
            {alumni.length} alumni · {reached} with a personal email. Internal only, never shown on the website.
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
      </div>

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
                <th className="px-4 py-2.5 font-medium">Personal email</th>
                <th className="px-4 py-2.5 font-medium">Now</th>
                <th className="px-4 py-2.5 font-medium">Location</th>
                <th className="px-4 py-2.5 font-medium">Last CBA role</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((a) => {
                const s = contactStatus(a);
                return (
                  <tr key={a.id} className="hover:bg-muted/20 cursor-pointer" onClick={() => setSelected(a)}>
                    <td className="px-4 py-2.5 font-medium">
                      <span className="flex items-center gap-1.5">
                        {a.name}
                        {a.linkedin_url && (
                          <a href={a.linkedin_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                            <Linkedin className="h-3.5 w-3.5 text-sky-700" />
                          </a>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{a.grad_year ?? "—"}</td>
                    <td className="px-4 py-2.5">
                      {a.personal_email ? (
                        <a href={`mailto:${a.personal_email}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                          {a.personal_email}
                        </a>
                      ) : (
                        <Badge variant={s.variant}>{s.label}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {[a.current_title, a.current_company].filter(Boolean).join(" @ ") || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{a.location ?? "—"}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{a.last_role_title ?? "—"}</td>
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

        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">{field("personal_email", "Personal email", "name@gmail.com")}</div>
          {field("current_title", "Title")}
          {field("current_company", "Company")}
          {field("location", "Location", "New York, NY")}
          {field("linkedin_url", "LinkedIn")}
          <div className="col-span-2 space-y-1">
            <Label className="text-xs">Notes</Label>
            <Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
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
