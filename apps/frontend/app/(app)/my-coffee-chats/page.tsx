"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, Coffee, Mail, Pencil, Undo2, UserX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SkeletonRows } from "@/components/ui/skeleton";
import { useApi } from "@/hooks/use-api";
import { useAppSession } from "@/hooks/session-context";
import { Page } from "@/components/layout/Page";

interface MyEvaluation {
  score: number | null;
  comments: string | null;
  chat_date: string | null;
  source: "form" | "ops";
  updated_at: string;
}

interface MyCoffeeChat {
  applicant_id: string;
  name: string;
  email: string;
  major: string | null;
  grad_date: string | null;
  fields_of_interest: string | null;
  cycle_id: string;
  cycle_name: string;
  cycle_active: boolean;
  cycle_created_at: string;
  pairing_status: "paired" | "sent";
  sent_at: string | null;
  chat_outcome: "no_chat" | "cleared" | null;
  evaluation: MyEvaluation | null;
}

// Same 1–3 scale the club has always used.
const QUICK_SCORES = [1, 1.5, 2, 2.5, 3];

function scoreColor(score: number) {
  return score >= 2.5 ? "bg-green-100 text-green-800" : score >= 2 ? "bg-yellow-100 text-yellow-800" : "bg-red-100 text-red-800";
}

export default function MyCoffeeChatsPage() {
  const api = useApi();
  const session = useAppSession();
  const { data: chats = [], isLoading } = useQuery<MyCoffeeChat[]>({
    queryKey: ["my-coffee-chats"],
    queryFn: () => api.get("/ops/v1/my-coffee-chats"),
    enabled: !!session?.accessToken,
  });

  // One section per recruitment cycle: active cycles first, then newest first.
  const cycles = Object.values(
    chats.reduce<Record<string, { id: string; name: string; active: boolean; created: string; chats: MyCoffeeChat[] }>>(
      (acc, c) => {
        (acc[c.cycle_id] ??= { id: c.cycle_id, name: c.cycle_name, active: c.cycle_active, created: c.cycle_created_at, chats: [] }).chats.push(c);
        return acc;
      },
      {},
    ),
  ).sort((a, b) => Number(b.active) - Number(a.active) || b.created.localeCompare(a.created));

  return (
    <Page>
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">My Coffee Chats</h1>
        <p className="text-sm text-muted-foreground">
          Applicants you&apos;ve been paired with. After each chat, give a score and a few sentences. Only
          recruitment leads see what you write.
        </p>
      </div>

      {isLoading ? (
        <SkeletonRows />
      ) : chats.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-surface px-6 py-14 text-center">
          <Coffee className="mx-auto h-8 w-8 text-muted-foreground/50" />
          <p className="mt-2 text-sm font-medium">No coffee chats assigned to you yet</p>
          <p className="text-xs text-muted-foreground">When recruitment pairs you with an applicant, they&apos;ll show up here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {cycles.map((cy) => <CycleSection key={cy.id} cycle={cy} />)}
        </div>
      )}
    </Page>
  );
}

function CycleSection({
  cycle,
}: {
  cycle: { id: string; name: string; active: boolean; chats: MyCoffeeChat[] };
}) {
  const pending = cycle.chats.filter((c) => cycle.active && !c.evaluation && !c.chat_outcome);
  const done = cycle.chats.filter((c) => c.evaluation);
  const skipped = cycle.chats.filter((c) => !c.evaluation && (c.chat_outcome || !cycle.active));
  // Open the cycles that still need something from you.
  const [open, setOpen] = useState(cycle.active);

  return (
    <section className="rounded-xl border bg-card shadow-surface">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-muted/30"
      >
        <ChevronRight className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="font-semibold">{cycle.name}</span>
        {!cycle.active && <span className="text-xs text-muted-foreground">closed</span>}
        <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {pending.length > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">{pending.length} to score</span>
          )}
          <span>{done.length} scored</span>
          {skipped.length > 0 && <span>· {skipped.length} {cycle.active ? "didn't happen" : "not scored"}</span>}
        </span>
      </button>

      {open && (
        <div className="space-y-5 border-t bg-muted/10 p-4">
          {cycle.active && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">To score</h3>
              {pending.length === 0 ? (
                <p className="flex items-center gap-1.5 rounded-xl border bg-card shadow-surface px-4 py-3 text-sm text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" /> All caught up. Thanks!
                </p>
              ) : (
                pending.map((c) => <ChatCard key={c.applicant_id} chat={c} />)
              )}
            </div>
          )}

          {done.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">
                Scored <span className="text-xs font-normal text-muted-foreground">{done.length}</span>
              </h3>
              {done.map((c) => <ChatCard key={c.applicant_id} chat={c} />)}
            </div>
          )}

          {skipped.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">
                {cycle.active ? "Didn't happen" : "Not scored"}{" "}
                <span className="text-xs font-normal text-muted-foreground">{skipped.length}</span>
              </h3>
              {skipped.map((c) => <SkippedRow key={c.applicant_id} chat={c} />)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ChatCard({ chat }: { chat: MyCoffeeChat }) {
  const api = useApi();
  const qc = useQueryClient();
  const ev = chat.evaluation;
  const [editing, setEditing] = useState(!ev);
  const [score, setScore] = useState<string>(ev?.score != null ? String(ev.score) : "");
  const [comments, setComments] = useState(ev?.comments ?? "");
  const [chatDate, setChatDate] = useState(ev?.chat_date ?? "");

  const n = Number(score);
  const valid = score !== "" && n >= 1 && n <= 3 && comments.trim().length > 0;

  const save = useMutation({
    meta: { successMessage: `Saved your evaluation of ${chat.name.split(" ")[0]}` },
    mutationFn: () =>
      api.put(`/ops/v1/my-coffee-chats/${chat.applicant_id}/evaluation`, {
        score: n,
        comments: comments.trim(),
        chat_date: chatDate.trim() || null,
      }),
    onSuccess: async () => {
      setEditing(false);
      await qc.invalidateQueries({ queryKey: ["my-coffee-chats"] });
    },
  });

  const noChat = useMutation({
    meta: { successMessage: `Moved ${chat.name.split(" ")[0]} to “Didn’t happen”` },
    mutationFn: () => api.put(`/ops/v1/my-coffee-chats/${chat.applicant_id}/outcome`, { happened: false }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-coffee-chats"] }),
  });

  const details = [chat.major, chat.grad_date && `Class of ${chat.grad_date}`].filter(Boolean).join(" · ");

  return (
    <div className="rounded-xl border bg-card shadow-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="font-medium">{chat.name}</p>
          <p className="text-xs text-muted-foreground">{details || "—"}</p>
          {chat.fields_of_interest && (
            <p className="mt-1 text-xs text-muted-foreground">Interested in: {chat.fields_of_interest}</p>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs">
          {chat.pairing_status === "paired" && <Badge variant="warning">Intro email not sent yet</Badge>}
          <a href={`mailto:${chat.email}`} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
            <Mail className="h-3.5 w-3.5" /> {chat.email}
          </a>
        </div>
      </div>

      {ev && !editing ? (
        <div className="flex items-start gap-3 border-t bg-muted/20 px-4 py-3">
          {ev.score != null && (
            <span className={`rounded px-2 py-0.5 text-sm font-semibold tabular-nums ${scoreColor(ev.score)}`}>{ev.score}</span>
          )}
          <p className="flex-1 whitespace-pre-line text-sm text-muted-foreground">{ev.comments ?? "—"}</p>
          {!chat.cycle_active ? null : ev.source === "ops" ? (
            <Button size="sm" variant="ghost" className="h-7" onClick={() => setEditing(true)}>
              <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Submitted via the form</span>
          )}
        </div>
      ) : (
        <div className="space-y-3 border-t bg-muted/20 px-4 py-3">
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs">Score (1–3)</Label>
              <div className="flex items-center gap-1">
                {QUICK_SCORES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScore(String(s))}
                    className={`h-8 w-10 rounded-md border text-sm tabular-nums transition-colors ${
                      n === s && score !== "" ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-muted"
                    }`}
                  >
                    {s}
                  </button>
                ))}
                <Input
                  type="number"
                  min={1}
                  max={3}
                  step={0.1}
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                  className="ml-1 h-8 w-20 bg-card"
                  aria-label="Exact score"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Date of chat <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input type="date" value={chatDate} onChange={(e) => setChatDate(e.target.value)} className="h-8 w-40 bg-card" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Comments</Label>
            <Textarea
              rows={3}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="How did it go? What stood out: interest in CBA, curiosity, communication, anything to flag."
              className="bg-card"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            {!ev && (
              <Button
                size="sm"
                variant="ghost"
                className="mr-auto text-muted-foreground"
                loading={noChat.isPending}
                onClick={() => noChat.mutate()}
                title="The chat never took place, so there's nothing to score"
              >
                <UserX className="h-3.5 w-3.5 mr-1.5" /> Chat didn&apos;t happen
              </Button>
            )}
            {ev && (
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
            <Button size="sm" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>
              {ev ? "Save changes" : "Submit evaluation"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SkippedRow({ chat }: { chat: MyCoffeeChat }) {
  const api = useApi();
  const qc = useQueryClient();
  const undo = useMutation({
    mutationFn: () => api.put(`/ops/v1/my-coffee-chats/${chat.applicant_id}/outcome`, { happened: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-coffee-chats"] }),
  });
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border bg-card shadow-surface px-4 py-2.5 text-sm">
      <div className="min-w-0">
        <span className="font-medium">{chat.name}</span>
        <span className="ml-2 text-xs text-muted-foreground">
          {chat.cycle_active ? "no score needed" : chat.chat_outcome === "no_chat" ? "didn't happen" : "never scored"}
        </span>
      </div>
      {chat.cycle_active && <Button size="sm" variant="ghost" className="h-7 text-muted-foreground" loading={undo.isPending} onClick={() => undo.mutate()}>
        <Undo2 className="h-3.5 w-3.5 mr-1" /> It did happen
      </Button>}
    </div>
  );
}
