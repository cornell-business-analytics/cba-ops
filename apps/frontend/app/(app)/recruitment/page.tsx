"use client";

import { useEffect, useState } from "react";
import { useAppSession } from "@/hooks/session-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import Image from "next/image";
import { Search, Plus, FileSpreadsheet, ChevronRight, Users, Check, ExternalLink, FileDown, RefreshCw, Settings, Trash2, ClipboardList, AlertCircle, XCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/recruitment/StatusBadge";
import { createApi } from "@/lib/api";
import type { CandidateStatus } from "@cba/types";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Page } from "@/components/layout/Page";

interface ApplicationCycle {
  id: string;
  name: string;
  open_date: string | null;
  close_date: string | null;
  is_active: boolean;
  sheet_url: string | null;
  column_mapping: Record<string, string> | null;
}

interface InterviewCategory {
  id: string;
  name: string;
  display_order: number;
}

interface InterviewRound {
  id: string;
  round_number: number;
  name: string;
  score_format: "numeric" | "ynm";
  interview_format: "group" | "individual";
  is_default: boolean;
  score_sheet_url: string | null;
  categories: InterviewCategory[];
}

interface Candidate {
  id: string;
  cycle_id: string;
  name: string;
  email: string;
  cornell_email: string;
  net_id: string | null;
  major: string | null;
  grad_year: string | null;
  status: CandidateStatus;
  headshot_url: string | null;
}

const STATUS_BORDER: Record<CandidateStatus, string> = {
  applied:      "border-l-slate-400",
  round_1:      "border-l-sky-400",
  round_2:      "border-l-amber-400",
  round_3:      "border-l-violet-400",
  offer:        "border-l-emerald-500",
  accepted:     "border-l-emerald-600",
  coffee_chat:  "border-l-sky-300",
  interviewing: "border-l-amber-300",
  rejected:     "border-l-red-400",
  withdrawn:    "border-l-gray-300",
};

// "Spring 2027" → sortable number (newest first when sorted desc). Unknown names sort last.
function semesterOrder(name: string): number {
  const m = name.match(/(Winter|Spring|Summer|Fall)\s+(\d{4})/i);
  if (!m) return -1;
  const term = ["winter", "spring", "summer", "fall"].indexOf(m[1].toLowerCase());
  return Number(m[2]) * 10 + term;
}

function toSheetUrl(raw: string): string {
  const s = raw.trim();
  if (s.startsWith("http")) return s;
  if (s.includes("spreadsheets/d/")) return `https://docs.google.com/${s}`;
  return `https://docs.google.com/spreadsheets/d/${s}`;
}

export default function RecruitmentPage() {
  const session = useAppSession();
  const api = () => createApi(session?.accessToken);
  const qc = useQueryClient();

  const canManage = session?.role === "recruitment" || session?.role === "eboard" || session?.role === "director";

  const [selectedCycleId, setSelectedCycleId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectBody, setRejectBody] = useState(
    `Hi,\n\nThank you for your interest in Cornell Business Analytics and for taking the time to apply. After careful consideration, we regret that we are unable to extend an offer at this time.\n\nWe appreciate the effort you put into your application and hope you'll consider applying again in the future.\n\nBest,\nCBA Recruitment Team`
  );

  // New cycle dialog
  const [newCycleOpen, setNewCycleOpen] = useState(false);
  const [newCycleForm, setNewCycleForm] = useState({ name: "", sheet_url: "" });

  // Sheet dialog
  const [sheetDialogOpen, setSheetDialogOpen] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [sheetSaved, setSheetSaved] = useState(false);

  // Column mapping dialog
  const [colMapOpen, setColMapOpen] = useState(false);
  const [colMapForm, setColMapForm] = useState<Record<string, string>>({});

  // Import state
  const [importStatus, setImportStatus] = useState<"idle" | "syncing" | "done" | "error">("idle");
  const [importMsg, setImportMsg] = useState<string | null>(null);

  // Delete headshots confirm
  const [deleteHsOpen, setDeleteHsOpen] = useState(false);

  // Rounds
  const [roundUrls, setRoundUrls] = useState<Record<string, string>>({});
  const [roundStatus, setRoundStatus] = useState<Record<string, { status: "idle" | "syncing" | "done" | "error"; msg: string | null }>>({});
  const [newRoundOpen, setNewRoundOpen] = useState(false);
  const [newRoundForm, setNewRoundForm] = useState({ name: "", round_number: 1, score_format: "numeric", interview_format: "group" });

  const { data: cycles = [], isLoading: cyclesLoading } = useQuery<ApplicationCycle[]>({
    queryKey: ["app-cycles"],
    queryFn: () => api().get("/ops/v1/cycles"),
    enabled: !!session?.accessToken,
  });

  const { data: candidates = [], isLoading: candidatesLoading } = useQuery<Candidate[]>({
    queryKey: ["candidates", selectedCycleId],
    queryFn: () => api().get(`/ops/v1/candidates?cycle_id=${selectedCycleId}`),
    enabled: !!session?.accessToken && !!selectedCycleId,
  });

  const { data: rounds = [] } = useQuery<InterviewRound[]>({
    queryKey: ["rounds", selectedCycleId],
    queryFn: () => api().get(`/ops/v1/cycles/${selectedCycleId}/rounds`),
    enabled: !!session?.accessToken && !!selectedCycleId,
  });

  interface EmailRecipients { sender_email: string | null; cc: string[] }
  const { data: emailRecipients } = useQuery<EmailRecipients>({
    queryKey: ["email-recipients", selectedCycleId],
    queryFn: () => api().get(`/ops/v1/cycles/${selectedCycleId}/email-recipients`),
    enabled: !!session?.accessToken && !!selectedCycleId && (canManage || session?.role === "director"),
  });

  // No auto-select: the user picks a cycle first. The choice lives in ?cycle=
  // so refresh and "back" from a candidate return to the same cycle.
  useEffect(() => {
    if (selectedCycleId || cycles.length === 0) return;
    const fromUrl = new URLSearchParams(window.location.search).get("cycle");
    if (fromUrl && cycles.some((c) => c.id === fromUrl)) setSelectedCycleId(fromUrl);
  }, [cycles, selectedCycleId]);

  function selectCycle(id: string) {
    setSelectedCycleId(id);
    setSearch("");
    setSelectedIds(new Set());
    const url = id ? `${window.location.pathname}?cycle=${id}` : window.location.pathname;
    window.history.replaceState(null, "", url);
  }

  const sortedCycles = [...cycles].sort((a, b) => semesterOrder(b.name) - semesterOrder(a.name));

  // Sync round URL inputs when rounds data loads
  useEffect(() => {
    if (rounds.length === 0) return;
    setRoundUrls(prev => {
      const next = { ...prev };
      for (const r of rounds) {
        if (!(r.id in next)) next[r.id] = r.score_sheet_url ?? "";
      }
      return next;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rounds]);

  const selectedCycle = cycles.find((c) => c.id === selectedCycleId) ?? null;

  const createCycle = useMutation({
    meta: { successMessage: "Cycle created", inlineError: true },
    mutationFn: () => api().post<ApplicationCycle>("/ops/v1/cycles", {
      name: newCycleForm.name,
      sheet_url: newCycleForm.sheet_url || null,
    }),
    onSuccess: (data: ApplicationCycle) => {
      qc.invalidateQueries({ queryKey: ["app-cycles"] });
      selectCycle(data.id);
      setNewCycleOpen(false);
      setNewCycleForm({ name: "", sheet_url: "" });
    },
  });

  const saveSheetUrl = useMutation({
    mutationFn: () => api().patch<ApplicationCycle>(`/ops/v1/cycles/${selectedCycleId}`, {
      sheet_url: sheetUrl || null,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["app-cycles"] });
      setSheetSaved(true);
    },
  });

  const [delibLoading, setDelibLoading] = useState(false);
  const [delibError, setDelibError] = useState<string | null>(null);

  async function downloadDelibDeck() {
    if (!session?.accessToken || !selectedCycleId) return;
    setDelibLoading(true);
    setDelibError(null);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL ?? ""}/ops/v1/cycles/${selectedCycleId}/delib-deck`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        setDelibError(`${res.status} ${res.statusText}${text ? `: ${text}` : ""}`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `delib_${selectedCycle?.name ?? "deck"}.pptx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      setDelibError(e instanceof Error ? e.message : String(e));
    } finally {
      setDelibLoading(false);
    }
  }

  const toggleActive = useMutation({
    meta: { successMessage: "Cycle updated" },
    mutationFn: (cycle: ApplicationCycle) =>
      api().patch<ApplicationCycle>(`/ops/v1/cycles/${cycle.id}`, { is_active: !cycle.is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["app-cycles"] }),
  });

  const importMutation = useMutation({
    mutationFn: () => api().post<{ imported: number; updated: number; skipped: number; missing_cols: string[]; headshots_downloaded: number; headshot_errors: string[] }>(
      `/ops/v1/cycles/${selectedCycleId}/import`, {}
    ),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["candidates", selectedCycleId] });
      setImportStatus("done");
      const parts: string[] = [];
      if (data.imported > 0) parts.push(`${data.imported} new`);
      if (data.updated > 0) parts.push(`${data.updated} updated`);
      if (data.skipped > 0) parts.push(`${data.skipped} skipped`);
      setImportMsg(parts.length ? parts.join(", ") : "Up to date");
      if (data.headshots_downloaded > 0) setImportMsg(m => `${m} · ${data.headshots_downloaded} headshots`);
      if (data.headshot_errors.length > 0) setImportMsg(m => `${m} · headshot error: ${data.headshot_errors[0]}`);
      if (data.missing_cols.length > 0) setImportMsg(m => `${m} · missing cols: ${data.missing_cols.join(", ")}`);
    },
    onError: (err: Error) => { setImportStatus("error"); setImportMsg(err.message); },
  });

  const saveColMap = useMutation({
    meta: { successMessage: "Column mapping saved" },
    mutationFn: (mapping: Record<string, string>) =>
      api().patch<ApplicationCycle>(`/ops/v1/cycles/${selectedCycleId}`, { column_mapping: mapping }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["app-cycles"] }); setColMapOpen(false); },
  });

  const [rejectStatus, setRejectStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [rejectMsg, setRejectMsg] = useState<string | null>(null);
  const [rejectSubject, setRejectSubject] = useState("[CBA] Application Update");

  const [emailStep, setEmailStep] = useState<"form" | "preview">("form");

  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [advanceStatus, setAdvanceStatus] = useState<"idle" | "done" | "error">("idle");
  const [advanceMsg, setAdvanceMsg] = useState<string | null>(null);
  const [advanceTemplate, setAdvanceTemplate] = useState<"general" | "round">("general");
  const [advanceSubject, setAdvanceSubject] = useState("[CBA] Application Update");
  const [advanceForm, setAdvanceForm] = useState({
    interview_date: "",
    interview_time: "",
    location: "",
    rsvp_link: "",
    link_text: "here",
    deadline: "",
  });
  const [roundForm, setRoundForm] = useState({
    semester: "",
    round_name: "Round 1",
    round_description: "",
    date: "",
    time_slots: "",
    location: "",
    dress_code: "Business Professional",
    slot_duration: "20",
    rsvp_link: "",
    link_text: "here",
    deadline: "",
    conflict_emails: "",
    sign_off: "",
  });

  function textToHtml(text: string): string {
    return "<p>" + text.split(/\n\n+/).map(para => para.replace(/\n/g, "<br>")).join("</p><p>") + "</p>";
  }

  function buildGeneralBody(f: typeof advanceForm): string {
    const link = f.rsvp_link
      ? `<a href="${f.rsvp_link}" style="color:#1B7A3C;text-decoration:underline">${f.link_text || "here"}</a>`
      : (f.link_text || "here");
    return [
      "<p>Hi,</p>",
      "<p>Congratulations! We are excited to invite you to the next round of the Cornell Business Analytics recruitment process.</p>",
      `<p>Please sign up for your interview slot ${link}</p>`,
      `<p><strong>Interview Details:</strong><br>Date: ${f.interview_date}<br>Time: ${f.interview_time}<br>Location: ${f.location}</p>`,
      `<p>Please sign up by ${f.deadline}.</p>`,
      "<p>We look forward to seeing you!</p>",
      "<p>Best,<br>CBA Recruitment Team</p>",
    ].join("");
  }

  function buildRoundBody(f: typeof roundForm): string {
    const link = f.rsvp_link
      ? `<a href="${f.rsvp_link}" style="color:#1B7A3C;text-decoration:underline">${f.link_text || "here"}</a>`
      : (f.link_text || "here");
    return [
      "<p>Dear Applicant,</p>",
      `<p>Congratulations on making it to ${f.round_name} of CBA's ${f.semester} application process. This round will be ${f.round_description}, and the details of this round can be found below:</p>`,
      `<p>Date: ${f.date}<br>Interview Time Slots: ${f.time_slots}<br>Location: ${f.location}<br>Dress Code: ${f.dress_code}</p>`,
      `<p>Please comment on one cell for a ${f.slot_duration}-minute slot by typing your name and netID ${link}</p>`,
      `<p>Please sign up BY ${f.deadline} or else you will not be advancing past ${f.round_name}. Please note that this is first-come, first-serve. Unfortunately, we have limited capacity in each time slot, so if you have a conflict please contact all three of us at ${f.conflict_emails} as soon as possible.</p>`,
      "<p>We look forward to meeting you virtually!</p>",
      `<p>Best,<br>${f.sign_off}</p>`,
    ].join("");
  }

  const bulkAdvance = useMutation({
    mutationFn: () => api().post<{ advanced: number; email_sent: boolean; error: string | null }>(
      `/ops/v1/cycles/${selectedCycleId}/bulk-advance`,
      {
        candidate_ids: Array.from(selectedIds),
        subject: advanceSubject,
        custom_body: advanceTemplate === "round" ? buildRoundBody(roundForm) : buildGeneralBody(advanceForm),
        ...advanceForm,
      }
    ),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["candidates", selectedCycleId] });
      setSelectedIds(new Set());
      setAdvanceStatus("done");
      setAdvanceMsg(
        data.email_sent
          ? `${data.advanced} advanced · email sent`
          : `${data.advanced} advanced · email failed: ${data.error}`
      );
      setAdvanceOpen(false);
    },
    onError: (err: Error) => { setAdvanceStatus("error"); setAdvanceMsg(err.message); },
  });

  const bulkReject = useMutation({
    mutationFn: () => api().post<{ rejected: number; email_sent: boolean; error: string | null }>(
      `/ops/v1/cycles/${selectedCycleId}/bulk-reject`,
      { candidate_ids: Array.from(selectedIds), subject: rejectSubject, email_body: textToHtml(rejectBody) }
    ),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["candidates", selectedCycleId] });
      setSelectedIds(new Set());
      setRejectStatus("done");
      setRejectMsg(
        data.email_sent
          ? `${data.rejected} rejected · email sent`
          : `${data.rejected} rejected · email failed: ${data.error}`
      );
      setRejectOpen(false);
    },
    onError: (err: Error) => { setRejectStatus("error"); setRejectMsg(err.message); },
  });

  const purgeHeadshots = useMutation({
    mutationFn: () => api().delete<{ deleted: number }>(`/ops/v1/cycles/${selectedCycleId}/headshots`),
    onSuccess: (data) => { qc.invalidateQueries({ queryKey: ["candidates", selectedCycleId] }); setDeleteHsOpen(false); alert(`Deleted ${data.deleted} headshot(s) from storage.`); },
    onError: (err: Error) => { alert(`Failed: ${err.message}`); },
  });

  const createRound = useMutation({
    meta: { successMessage: "Round created" },
    mutationFn: (form: typeof newRoundForm) =>
      api().post<InterviewRound>(`/ops/v1/cycles/${selectedCycleId}/rounds`, {
        ...form,
        round_number: Number(form.round_number),
        categories: [],
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rounds", selectedCycleId] });
      setNewRoundOpen(false);
      setNewRoundForm(f => ({ ...f, name: "", round_number: f.round_number + 1 }));
    },
  });

  async function saveRoundUrl(roundId: string) {
    const url = roundUrls[roundId] ?? "";
    await api().patch(`/ops/v1/rounds/${roundId}`, { score_sheet_url: url || null });
    qc.invalidateQueries({ queryKey: ["rounds", selectedCycleId] });
  }

  async function importRoundScores(roundId: string) {
    setRoundStatus(s => ({ ...s, [roundId]: { status: "syncing", msg: null } }));
    try {
      const data = await api().post<{ imported: number; updated: number; skipped: number; missing_candidates: string[]; missing_members: string[] }>(
        `/ops/v1/rounds/${roundId}/import-scores`, {}
      );
      const parts: string[] = [];
      if (data.imported > 0) parts.push(`${data.imported} new`);
      if (data.updated > 0) parts.push(`${data.updated} updated`);
      if (data.skipped > 0) parts.push(`${data.skipped} skipped`);
      let msg = parts.length ? parts.join(", ") : "Up to date";
      if (data.missing_candidates.length > 0) msg += ` · unmatched candidates: ${data.missing_candidates.join(", ")}`;
      if (data.missing_members.length > 0) msg += ` · unmatched members: ${data.missing_members.join(", ")}`;
      setRoundStatus(s => ({ ...s, [roundId]: { status: "done", msg } }));
    } catch (err) {
      setRoundStatus(s => ({ ...s, [roundId]: { status: "error", msg: (err as Error).message } }));
    }
  }

  const filtered = candidates
    .filter((c) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q)
        || c.cornell_email.toLowerCase().includes(q)
        || (c.net_id ?? "").toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const aRej = a.status === "rejected" || a.status === "withdrawn" ? 1 : 0;
      const bRej = b.status === "rejected" || b.status === "withdrawn" ? 1 : 0;
      return aRej - bRej;
    });

  // ─── Empty state ──────────────────────────────────────────────────────────
  if (!cyclesLoading && cycles.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6">
        <div className="rounded-xl border border-dashed border-border p-12 text-center max-w-sm">
          <Users className="h-10 w-10 mx-auto text-muted-foreground/40 mb-4" />
          <h2 className="text-lg font-semibold mb-1">No recruitment cycles yet</h2>
          <p className="text-sm text-muted-foreground mb-5">
            Create a cycle to start tracking candidates and connecting your application sheet.
          </p>
          {canManage && (
            <Button onClick={() => setNewCycleOpen(true)}>
              <Plus className="h-4 w-4 mr-1.5" /> Create First Cycle
            </Button>
          )}
        </div>
        <NewCycleDialog
          open={newCycleOpen}
          onOpenChange={setNewCycleOpen}
          form={newCycleForm}
          setForm={setNewCycleForm}
          onSubmit={() => createCycle.mutate()}
          isPending={createCycle.isPending}
        />
      </div>
    );
  }

  return (
    <Page width="wide">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Recruitment</h1>
        {canManage && (
          <Button size="sm" onClick={() => setNewCycleOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> New Cycle
          </Button>
        )}
      </div>

      {/* Cycle selector */}
      {!selectedCycle ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Choose a cycle to open.</p>
          {cyclesLoading ? (
            <SkeletonRows rows={4} className="rounded-xl border bg-card shadow-surface" />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sortedCycles.map((c) => (
                <button
                  key={c.id}
                  onClick={() => selectCycle(c.id)}
                  className="group flex items-center justify-between rounded-xl border bg-card shadow-surface px-4 py-4 text-left transition-colors hover:border-foreground/40 hover:bg-muted/30"
                >
                  <div>
                    <p className="font-medium">{c.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {c.is_active ? "Active" : "Inactive"}
                      {c.sheet_url ? " · Sheet connected" : " · No sheet"}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground" />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => selectCycle("")}>
            All cycles
          </Button>
          {sortedCycles.map((c) => (
            <button
              key={c.id}
              onClick={() => selectCycle(c.id)}
              className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                selectedCycleId === c.id
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-foreground hover:bg-muted/40"
              }`}
            >
              {c.name}
              {c.is_active && (
                <span className={`h-1.5 w-1.5 rounded-full ${selectedCycleId === c.id ? "bg-emerald-400" : "bg-emerald-500"}`} />
              )}
            </button>
          ))}
        </div>
      )}

      {selectedCycle && (
        <>
          {/* Sheet connection banner */}
          <div className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm ${
            selectedCycle.sheet_url
              ? "border-emerald-200 bg-emerald-50"
              : "border-dashed border-border bg-muted/20"
          }`}>
            <FileSpreadsheet className={`h-4 w-4 shrink-0 ${selectedCycle.sheet_url ? "text-emerald-600" : "text-muted-foreground"}`} />
            {selectedCycle.sheet_url ? (
              <>
                <span className="text-emerald-800 font-medium">Application sheet connected</span>
                <a
                  href={toSheetUrl(selectedCycle.sheet_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-xs text-emerald-700 hover:underline ml-1"
                >
                  Open sheet <ExternalLink className="h-3 w-3" />
                </a>
                <div className="ml-auto flex items-center gap-2">
                  {/* Import status */}
                  {importStatus !== "idle" && (
                    <span className={`text-xs flex items-center gap-1 ${importStatus === "error" ? "text-destructive" : "text-emerald-700"}`}>
                      {importStatus === "syncing" && <RefreshCw className="h-3 w-3 animate-spin" />}
                      {importStatus === "done" && <Check className="h-3 w-3" />}
                      {importMsg}
                    </span>
                  )}
                  <Button size="sm" variant="outline" className="h-7 text-xs border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                    onClick={() => { setSheetUrl(selectedCycle.sheet_url ?? ""); setSheetSaved(false); setSheetDialogOpen(true); }}>
                    Update sheet
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                    disabled={importMutation.isPending}
                    onClick={() => { setImportStatus("syncing"); setImportMsg(null); importMutation.mutate(); }}
                  >
                    <RefreshCw className={`h-3 w-3 mr-1 ${importMutation.isPending ? "animate-spin" : ""}`} />
                    Import candidates
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 text-xs" title="Column mapping"
                    onClick={() => { setColMapForm(selectedCycle.column_mapping ?? {}); setColMapOpen(true); }}>
                    <Settings className="h-3 w-3" />
                  </Button>
                </div>
              </>
            ) : (
              <>
                <span className="text-muted-foreground">No application sheet connected</span>
                {canManage && (
                  <Button size="sm" variant="outline" className="ml-auto h-7 text-xs"
                    onClick={() => { setSheetUrl(""); setSheetSaved(false); setSheetDialogOpen(true); }}>
                    <FileSpreadsheet className="h-3 w-3 mr-1" /> Connect Sheet
                  </Button>
                )}
              </>
            )}
          </div>


          {/* Interview rounds */}
          {(session?.role === "director" || session?.role === "eboard") && (
            <div className="rounded-xl border bg-card shadow-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                  <ClipboardList className="h-3.5 w-3.5" /> Interview Rounds
                </p>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setNewRoundOpen(true)}>
                  <Plus className="h-3 w-3 mr-1" /> Add round
                </Button>
              </div>
              {rounds.length === 0 ? (
                <p className="text-xs text-muted-foreground">No rounds yet. Add a round to start tracking interview scores.</p>
              ) : (
                <div className="space-y-3">
                  {rounds.sort((a, b) => a.round_number - b.round_number).map((round) => {
                    const rs = roundStatus[round.id] ?? { status: "idle", msg: null };
                    const localUrl = roundUrls[round.id] ?? round.score_sheet_url ?? "";
                    const urlChanged = localUrl !== (round.score_sheet_url ?? "");
                    return (
                      <div key={round.id} className="rounded-md border p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium">{round.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {round.score_format === "numeric" ? "Numeric (0–5)" : "Y/M/N"} · {round.categories.map(c => c.name).join(", ") || "No categories"}
                            </p>
                          </div>
                          {rs.status !== "idle" && (
                            <span className={`text-xs flex items-center gap-1 ${rs.status === "error" ? "text-destructive" : "text-emerald-700"}`}>
                              {rs.status === "syncing" && <RefreshCw className="h-3 w-3 animate-spin" />}
                              {rs.status === "done" && <Check className="h-3 w-3" />}
                              {rs.status === "error" && <AlertCircle className="h-3 w-3" />}
                              <span className="max-w-xs truncate">{rs.msg}</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            className="h-7 text-xs flex-1"
                            placeholder="Paste score sheet URL…"
                            value={localUrl}
                            onChange={e => setRoundUrls(u => ({ ...u, [round.id]: e.target.value }))}
                          />
                          {urlChanged && (
                            <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={() => saveRoundUrl(round.id)}>
                              Save URL
                            </Button>
                          )}
                          <Button
                            size="sm"
                            className="h-7 text-xs shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
                            disabled={!round.score_sheet_url || rs.status === "syncing"}
                            onClick={() => importRoundScores(round.id)}
                          >
                            <RefreshCw className={`h-3 w-3 mr-1 ${rs.status === "syncing" ? "animate-spin" : ""}`} />
                            Import scores
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Controls row */}
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Search by name, email, NetID…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {selectedIds.size > 0 && (
              <>
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => { setAdvanceStatus("idle"); setAdvanceMsg(null); setAdvanceOpen(true); }}
                >
                  <ChevronRight className="h-4 w-4 mr-1" /> Advance {selectedIds.size}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => { setRejectStatus("idle"); setRejectMsg(null); setRejectOpen(true); }}
                >
                  <XCircle className="h-4 w-4 mr-1" /> Reject {selectedIds.size}
                </Button>
              </>
            )}
            {advanceStatus !== "idle" && (
              <span className={`text-xs flex items-center gap-1 ${advanceStatus === "error" ? "text-destructive" : "text-emerald-700"}`}>
                {advanceStatus === "done" && <Check className="h-3 w-3" />}
                {advanceMsg}
              </span>
            )}
            {rejectStatus !== "idle" && (
              <span className={`text-xs flex items-center gap-1 ${rejectStatus === "error" ? "text-destructive" : "text-emerald-700"}`}>
                {rejectStatus === "done" && <Check className="h-3 w-3" />}
                {rejectMsg}
              </span>
            )}
            <div className="flex items-center gap-2 ml-auto">
              <div className="flex flex-col items-end gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={downloadDelibDeck}
                  disabled={delibLoading || candidates.length === 0}
                  title="Download PowerPoint delib deck for interviewing/offer/accepted candidates"
                  loading={delibLoading}
                >
                  <FileDown className="h-4 w-4 mr-1" />
                  Delib Deck
                </Button>
                {delibError && (
                  <span className="text-xs text-destructive max-w-xs text-right font-mono">{delibError}</span>
                )}
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => toggleActive.mutate(selectedCycle)}
                  disabled={toggleActive.isPending}
                >
                  {selectedCycle.is_active ? "Close cycle" : "Mark active"}
                </Button>
              )}
              {(session?.role === "director" || session?.role === "eboard") && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  title="Delete all headshots from storage for this cycle"
                  onClick={() => setDeleteHsOpen(true)}
                >
                  <Trash2 className="h-4 w-4 mr-1" /> Delete headshots
                </Button>
              )}
            </div>
          </div>

          {/* Table */}
          <div className="rounded-xl border bg-card shadow-surface overflow-hidden">
            {candidatesLoading ? (
              <SkeletonRows />
            ) : filtered.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm text-muted-foreground">
                  {candidates.length === 0
                    ? "No candidates yet. Connect your application sheet to import."
                    : "No candidates match your search."}
                </p>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-muted/40 border-b">
                  <tr>
                    <th className="pl-4 pr-2 py-2.5 w-8">
                      <input
                        type="checkbox"
                        className="rounded"
                        checked={filtered.length > 0 && filtered.every(c => selectedIds.has(c.id))}
                        onChange={(e) => {
                          setSelectedIds(e.target.checked ? new Set(filtered.map(c => c.id)) : new Set());
                        }}
                      />
                    </th>
                    {["Name", "NetID", "Major", "Grad Year", "Status", ""].map((h) => (
                      <th key={h} className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground tracking-wide">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((c) => (
                    <tr key={c.id} className={`border-l-2 ${STATUS_BORDER[c.status]} hover:bg-muted/20 transition-colors ${selectedIds.has(c.id) ? "bg-muted/30" : ""}`}>
                      <td className="pl-4 pr-2 py-2.5 w-8">
                        <input
                          type="checkbox"
                          className="rounded"
                          checked={selectedIds.has(c.id)}
                          onChange={(e) => {
                            setSelectedIds(prev => {
                              const next = new Set(prev);
                              e.target.checked ? next.add(c.id) : next.delete(c.id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          {c.headshot_url ? (
                            <Image
                              src={c.headshot_url}
                              alt=""
                              width={36}
                              height={36}
                              unoptimized
                              className="rounded-full object-cover shrink-0 h-9 w-9"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded-full bg-muted shrink-0" />
                          )}
                          <div>
                            <p className="font-medium">{c.name}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">{c.cornell_email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground text-xs">{c.net_id ?? "—"}</td>
                      <td className="px-4 py-2.5">{c.major ?? "—"}</td>
                      <td className="px-4 py-2.5">{c.grad_year ?? "—"}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Link href={`/recruitment/${c.id}`} className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
                          View <ChevronRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {filtered.length > 0 && filtered.length < candidates.length && (
            <p className="text-xs text-muted-foreground text-right">
              Showing {filtered.length} of {candidates.length} candidate{candidates.length !== 1 ? "s" : ""}
            </p>
          )}
        </>
      )}

      {/* New Cycle dialog */}
      <NewCycleDialog
        open={newCycleOpen}
        onOpenChange={setNewCycleOpen}
        form={newCycleForm}
        setForm={setNewCycleForm}
        onSubmit={() => createCycle.mutate()}
        isPending={createCycle.isPending}
        error={createCycle.isError ? (createCycle.error as Error).message : null}
      />

      {/* Column mapping dialog */}
      <Dialog open={colMapOpen} onOpenChange={setColMapOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Settings className="h-4 w-4" /> Column Mapping</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">Enter the exact column header from your Google Form/Sheet. Leave blank to use the default.</p>
          <div className="space-y-3 py-2">
            {([
              ["timestamp_col", "Timestamp", "Timestamp"],
              ["personal_email_col", "Personal Email", "Email Address"],
              ["cornell_email_col", "Cornell Email", "Cornell Email"],
              ["name_col", "Name", "Name"],
              ["pronouns_col", "Pronouns", "Pronouns"],
              ["netid_col", "NetID", "NetID"],
              ["year_col", "Year", "Year"],
              ["transfer_col", "Transfer student?", "Are you a transfer student?"],
              ["college_col", "College", "College"],
              ["major_col", "Major(s)", "Major(s)"],
              ["headshot_col", "Headshot upload", "[Optional] Please upload a headshot"],
              ["gender_col", "Gender identity", "How do you identify?"],
              ["ethnicity_col", "Ethnicity", "How do you identify?.1"],
            ] as [string, string, string][]).map(([key, label, placeholder]) => (
              <div key={key} className="grid grid-cols-2 gap-2 items-center">
                <Label className="text-xs">{label}</Label>
                <Input
                  className="h-7 text-xs"
                  placeholder={placeholder}
                  value={colMapForm[key] ?? ""}
                  onChange={e => setColMapForm(f => ({ ...f, [key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setColMapOpen(false)}>Cancel</Button>
            <Button onClick={() => saveColMap.mutate(colMapForm)} disabled={saveColMap.isPending} loading={saveColMap.isPending}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete headshots confirm */}
      <Dialog open={deleteHsOpen} onOpenChange={setDeleteHsOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Delete headshots</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            This will permanently delete all candidate headshots for <strong>{selectedCycle?.name}</strong> from R2 storage and clear their headshot URLs. This cannot be undone.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteHsOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => purgeHeadshots.mutate()} disabled={purgeHeadshots.isPending} loading={purgeHeadshots.isPending}>
              Delete headshots
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New Round dialog */}
      <Dialog open={newRoundOpen} onOpenChange={setNewRoundOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Add Interview Round</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Round name</Label>
              <Input
                placeholder="e.g. Round 1"
                value={newRoundForm.name}
                onChange={e => setNewRoundForm(f => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Round #</Label>
                <Input
                  type="number"
                  className="h-8 text-sm"
                  value={newRoundForm.round_number}
                  onChange={e => setNewRoundForm(f => ({ ...f, round_number: Number(e.target.value) }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Score format</Label>
                <select
                  className="flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
                  value={newRoundForm.score_format}
                  onChange={e => setNewRoundForm(f => ({ ...f, score_format: e.target.value }))}
                >
                  <option value="numeric">Numeric (0–5)</option>
                  <option value="ynm">Y/M/N</option>
                </select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewRoundOpen(false)}>Cancel</Button>
            <Button
              onClick={() => createRound.mutate(newRoundForm)}
              disabled={!newRoundForm.name.trim() || createRound.isPending}
              loading={createRound.isPending}
            >
              Create round
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sheet dialog */}
      <Dialog open={sheetDialogOpen} onOpenChange={(o) => { setSheetDialogOpen(o); if (!o) setSheetSaved(false); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4" /> Connect Application Sheet
            </DialogTitle>
          </DialogHeader>
          {sheetSaved ? (
            <div className="py-6 text-center space-y-2">
              <Check className="h-8 w-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-medium">Sheet URL saved!</p>
              <p className="text-xs text-muted-foreground">
                Full import — pulling candidates directly from the sheet — is coming soon.
                For now you can open the sheet to reference it.
              </p>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label>Google Sheet URL</Label>
                <Input
                  placeholder="https://docs.google.com/spreadsheets/d/…"
                  value={sheetUrl}
                  onChange={(e) => setSheetUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Paste the full URL from your application spreadsheet. Import functionality is coming soon.
                </p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setSheetDialogOpen(false); setSheetSaved(false); }}>
              {sheetSaved ? "Close" : "Cancel"}
            </Button>
            {!sheetSaved && (
              <Button onClick={() => saveSheetUrl.mutate()} disabled={!sheetUrl.trim() || saveSheetUrl.isPending} loading={saveSheetUrl.isPending}>
                Save
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk advance dialog */}
      {/* Bulk advance dialog */}
      <Dialog open={advanceOpen} onOpenChange={(o) => { setAdvanceOpen(o); if (!o) setEmailStep("form"); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ChevronRight className="h-4 w-4 text-emerald-600" />
              {emailStep === "form" ? `Advance ${selectedIds.size} candidate${selectedIds.size !== 1 ? 's' : ''} to next round` : "Review email before sending"}

            </DialogTitle>
          </DialogHeader>

          {emailStep === "form" ? (
            <div className="space-y-3 py-1 max-h-[60vh] overflow-y-auto pr-1">
              {/* Template selector */}
              <div className="flex gap-2">
                <button
                  type="button"
                  className={`flex-1 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${advanceTemplate === "general" ? "bg-emerald-600 text-white border-emerald-600" : "border-input hover:bg-muted"}`}
                  onClick={() => setAdvanceTemplate("general")}
                >
                  Round 1
                </button>
                <button
                  type="button"
                  className={`flex-1 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${advanceTemplate === "round" ? "bg-emerald-600 text-white border-emerald-600" : "border-input hover:bg-muted"}`}
                  onClick={() => setAdvanceTemplate("round")}
                >
                  Interview Round
                </button>
              </div>

              {/* Subject — shared */}
              <div className="space-y-1.5">
                <Label className="text-xs">Email subject</Label>
                <Input className="h-8 text-sm" value={advanceSubject} onChange={e => setAdvanceSubject(e.target.value)} />
              </div>

              {advanceTemplate === "general" ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Interview date</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. Monday, September 15" value={advanceForm.interview_date} onChange={e => setAdvanceForm(f => ({ ...f, interview_date: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Interview time</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. 5:00 PM – 7:00 PM" value={advanceForm.interview_time} onChange={e => setAdvanceForm(f => ({ ...f, interview_time: e.target.value }))} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Location</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. Statler Hall Room 196" value={advanceForm.location} onChange={e => setAdvanceForm(f => ({ ...f, location: e.target.value }))} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Sign-up link (URL)</Label>
                      <Input className="h-8 text-sm" placeholder="https://…" value={advanceForm.rsvp_link} onChange={e => setAdvanceForm(f => ({ ...f, rsvp_link: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Link display text</Label>
                      <Input className="h-8 text-sm" placeholder='e.g. "here"' value={advanceForm.link_text} onChange={e => setAdvanceForm(f => ({ ...f, link_text: e.target.value }))} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Sign-up deadline</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. tonight by 6:00 PM" value={advanceForm.deadline} onChange={e => setAdvanceForm(f => ({ ...f, deadline: e.target.value }))} />
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Semester</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. Fall 2025" value={roundForm.semester} onChange={e => setRoundForm(f => ({ ...f, semester: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Round name</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. Round 1" value={roundForm.round_name} onChange={e => setRoundForm(f => ({ ...f, round_name: e.target.value }))} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Round description</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. a Social Round held over Zoom" value={roundForm.round_description} onChange={e => setRoundForm(f => ({ ...f, round_description: e.target.value }))} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Date</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. Monday, September 15" value={roundForm.date} onChange={e => setRoundForm(f => ({ ...f, date: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Time slots</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. 5:00–7:00 PM" value={roundForm.time_slots} onChange={e => setRoundForm(f => ({ ...f, time_slots: e.target.value }))} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Location / platform</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. Zoom / Statler Hall 196" value={roundForm.location} onChange={e => setRoundForm(f => ({ ...f, location: e.target.value }))} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Dress code</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. Business Professional" value={roundForm.dress_code} onChange={e => setRoundForm(f => ({ ...f, dress_code: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Slot duration (min)</Label>
                      <Input className="h-8 text-sm" placeholder="e.g. 20" value={roundForm.slot_duration} onChange={e => setRoundForm(f => ({ ...f, slot_duration: e.target.value }))} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Sign-up spreadsheet link</Label>
                      <Input className="h-8 text-sm" placeholder="https://…" value={roundForm.rsvp_link} onChange={e => setRoundForm(f => ({ ...f, rsvp_link: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Link display text</Label>
                      <Input className="h-8 text-sm" placeholder='e.g. "here"' value={roundForm.link_text} onChange={e => setRoundForm(f => ({ ...f, link_text: e.target.value }))} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Sign-up deadline</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. TONIGHT 6:00 PM" value={roundForm.deadline} onChange={e => setRoundForm(f => ({ ...f, deadline: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Conflict contact emails</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. a@cornell.edu, b@cornell.edu" value={roundForm.conflict_emails} onChange={e => setRoundForm(f => ({ ...f, conflict_emails: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Sign-off (names)</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. Alice, Bob, and Carol" value={roundForm.sign_off} onChange={e => setRoundForm(f => ({ ...f, sign_off: e.target.value }))} />
                  </div>
                </>
              )}
            </div>
          ) : (
            <EmailPreview
              sender={emailRecipients?.sender_email ?? null}
              cc={emailRecipients?.cc ?? []}
              bcc={candidates.filter(c => selectedIds.has(c.id)).map(c => ({ name: c.name, email: c.email }))}
              subject={advanceSubject}
              body={advanceTemplate === "round" ? buildRoundBody(roundForm) : buildGeneralBody(advanceForm)}
            />
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => emailStep === "preview" ? setEmailStep("form") : setAdvanceOpen(false)}>
              {emailStep === "preview" ? "← Back" : "Cancel"}
            </Button>
            {emailStep === "form" ? (
              <Button
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={advanceTemplate === "round"
                  ? !roundForm.semester || !roundForm.rsvp_link || !roundForm.deadline || !roundForm.conflict_emails || !roundForm.sign_off
                  : !advanceForm.interview_date || !advanceForm.interview_time || !advanceForm.location || !advanceForm.rsvp_link || !advanceForm.deadline}
                onClick={() => setEmailStep("preview")}
              >
                Review email →
              </Button>
            ) : (
              <Button
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={bulkAdvance.isPending}
                onClick={() => bulkAdvance.mutate()}
                loading={bulkAdvance.isPending}
              >
                Confirm & send
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk reject dialog */}
      <Dialog open={rejectOpen} onOpenChange={(o) => { setRejectOpen(o); if (!o) setEmailStep("form"); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <XCircle className="h-4 w-4 text-destructive" />
              {emailStep === "form" ? `Reject ${selectedIds.size} candidate${selectedIds.size !== 1 ? "s" : ""}` : "Review email before sending"}
            </DialogTitle>
          </DialogHeader>

          {emailStep === "form" ? (
            <div className="space-y-3 py-1">
              <div className="space-y-1.5">
                <Label className="text-xs">Email subject</Label>
                <Input className="h-8 text-sm" value={rejectSubject} onChange={e => setRejectSubject(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Email body (BCC&apos;d to all selected)</Label>
                <Textarea className="text-sm min-h-[160px] resize-y" value={rejectBody} onChange={(e) => setRejectBody(e.target.value)} />
              </div>
            </div>
          ) : (
            <EmailPreview
              sender={emailRecipients?.sender_email ?? null}
              cc={emailRecipients?.cc ?? []}
              bcc={candidates.filter(c => selectedIds.has(c.id)).map(c => ({ name: c.name, email: c.email }))}
              subject={rejectSubject}
              body={textToHtml(rejectBody)}
            />
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => emailStep === "preview" ? setEmailStep("form") : setRejectOpen(false)}>
              {emailStep === "preview" ? "← Back" : "Cancel"}
            </Button>
            {emailStep === "form" ? (
              <Button variant="destructive" disabled={!rejectBody.trim()} onClick={() => setEmailStep("preview")}>
                Review email →
              </Button>
            ) : (
              <Button variant="destructive" disabled={bulkReject.isPending} onClick={() => bulkReject.mutate()} loading={bulkReject.isPending}>
                Confirm & send
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function NewCycleDialog({
  open, onOpenChange, form, setForm, onSubmit, isPending, error,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  form: { name: string; sheet_url: string };
  setForm: (f: { name: string; sheet_url: string }) => void;
  onSubmit: () => void;
  isPending: boolean;
  error?: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New Recruitment Cycle</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Cycle name</Label>
            <Input
              placeholder="e.g. Fall 2025"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter" && form.name.trim()) onSubmit(); }}
            />
          </div>
          <div className="space-y-1.5">
            <Label>
              Application sheet URL{" "}
              <span className="text-xs text-muted-foreground font-normal">(optional — can add later)</span>
            </Label>
            <Input
              placeholder="https://docs.google.com/spreadsheets/d/…"
              value={form.sheet_url}
              onChange={(e) => setForm({ ...form, sheet_url: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Link your Google Sheet with application responses. Import is coming soon.
            </p>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={onSubmit} disabled={!form.name.trim() || isPending} loading={isPending}>
            Create cycle
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EmailPreview({
  sender, cc, bcc, subject, body,
}: {
  sender: string | null;
  cc: string[];
  bcc: { name: string; email: string }[];
  subject: string;
  body: string;
}) {
  return (
    <div className="space-y-3 py-1 text-sm">
      <div className="rounded-lg border divide-y text-sm">
        <div className="flex gap-3 px-4 py-2.5">
          <span className="text-xs font-medium text-muted-foreground w-12 shrink-0 pt-0.5">From</span>
          <span>{sender ?? "Connected Gmail account"}</span>
        </div>
        <div className="flex gap-3 px-4 py-2.5">
          <span className="text-xs font-medium text-muted-foreground w-12 shrink-0 pt-0.5">Subject</span>
          <span className="font-medium">{subject}</span>
        </div>
        <div className="flex gap-3 px-4 py-2.5">
          <span className="text-xs font-medium text-muted-foreground w-12 shrink-0 pt-0.5">CC</span>
          <span className="text-muted-foreground">
            {cc.length > 0 ? cc.join(", ") : <span className="italic">none found</span>}
          </span>
        </div>
        <div className="flex gap-3 px-4 py-2.5">
          <span className="text-xs font-medium text-muted-foreground w-12 shrink-0 pt-0.5">BCC</span>
          <div className="flex flex-col gap-0.5 min-w-0">
            {bcc.map(r => (
              <span key={r.email} className="text-muted-foreground truncate">
                {r.name} <span className="text-xs opacity-70">&lt;{r.email}&gt;</span>
              </span>
            ))}
          </div>
        </div>
      </div>
      <div
        className="rounded-lg border px-4 py-3 bg-muted/20 max-h-52 overflow-y-auto text-xs text-foreground leading-relaxed [&_p]:mb-2 [&_a]:text-green-700 [&_a]:underline"
        dangerouslySetInnerHTML={{ __html: body }}
      />
    </div>
  );
}
