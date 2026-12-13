"use client";

import { useState } from "react";
import { useAppSession } from "@/hooks/session-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Plus, Coffee, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { createApi } from "@/lib/api";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Page } from "@/components/layout/Page";

interface Cycle {
  id: string;
  name: string;
  sheet_id: string | null;
  sender_name: string;
  sender_title: string;
  is_active: boolean;
  applicant_count: number;
}

interface GmailStatus {
  connected: boolean;
  account_email: string | null;
}

export default function CoffeeChatsPage() {
  const session = useAppSession();
  const router = useRouter();
  const qc = useQueryClient();
  const api = createApi(session?.accessToken);

  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState({ name: "", sheet_id: "", sender_title: "Director of Recruitment" });

  const { data: cycles = [], isLoading } = useQuery<Cycle[]>({
    queryKey: ["coffee-chat-cycles"],
    queryFn: () => api.get("/ops/v1/recruitment/cycles"),
    enabled: !!session?.accessToken,
  });

  const { data: gmailStatus } = useQuery<GmailStatus>({
    queryKey: ["gmail-status"],
    queryFn: () => api.get("/ops/v1/recruitment/gmail-status"),
    enabled: !!session?.accessToken,
  });

  const canConnectGmail = session?.role === "recruitment" || session?.role === "eboard" || session?.role === "director";

  const { data: authUrlData } = useQuery<{ url: string }>({
    queryKey: ["gmail-auth-url"],
    queryFn: () => api.get("/ops/v1/recruitment/gmail-auth-url"),
    enabled: !!session?.accessToken && canConnectGmail,
  });

  const createCycle = useMutation({
    meta: { successMessage: "Cycle created" },
    mutationFn: () => api.post<Cycle>("/ops/v1/recruitment/cycles", {
      name: form.name,
      sheet_id: form.sheet_id || null,
      sender_title: form.sender_title,
    }),
    onSuccess: (data: Cycle) => {
      qc.invalidateQueries({ queryKey: ["coffee-chat-cycles"] });
      setNewOpen(false);
      setForm({ name: "", sheet_id: "", sender_title: "Director of Recruitment" });
      router.push(`/recruitment/coffee-chats/${data.id}`);
    },
  });

  return (
    <Page>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Coffee className="h-5 w-5" /> Coffee Chats
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">Import applicants, assign pairings, send emails via Gmail.</p>
        </div>
        <Button size="sm" onClick={() => setNewOpen(true)}>
          <Plus className="h-4 w-4 mr-1" /> New Cycle
        </Button>
      </div>

      {/* Gmail status banner */}
      <div className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm ${gmailStatus?.connected ? "border-green-200 bg-green-50 text-green-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
        {gmailStatus?.connected ? (
          <>
            <Wifi className="h-4 w-4 shrink-0" />
            <span>Gmail connected as <strong>{gmailStatus.account_email}</strong></span>
            {canConnectGmail && authUrlData?.url && (
              <a href={authUrlData.url} className="ml-auto text-xs underline">Reconnect</a>
            )}
          </>
        ) : (
          <>
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>Gmail not connected — emails cannot be sent.</span>
            {canConnectGmail && authUrlData?.url && (
              <a href={authUrlData.url} className="ml-auto underline font-medium">Connect Gmail →</a>
            )}
            {!canConnectGmail && (
              <span className="ml-auto text-xs">Ask recruitment or eboard to connect Gmail.</span>
            )}
          </>
        )}
      </div>

      {/* Cycles list */}
      {isLoading ? (
        <SkeletonRows rows={4} className="rounded-xl border bg-card shadow-surface" />
      ) : cycles.length === 0 ? (
        <div className="rounded-lg border border-dashed p-12 text-center">
          <Coffee className="h-8 w-8 mx-auto text-muted-foreground/40 mb-3" />
          <p className="text-sm text-muted-foreground">No cycles yet. Create one to get started.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {cycles.map((c) => (
            <button
              key={c.id}
              onClick={() => router.push(`/recruitment/coffee-chats/${c.id}`)}
              className="w-full flex items-center justify-between rounded-xl border bg-card shadow-surface px-5 py-4 text-left hover:bg-muted/30 transition-colors"
            >
              <div>
                <p className="font-medium">{c.name}</p>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {c.applicant_count} applicant{c.applicant_count !== 1 ? "s" : ""}
                </p>
              </div>
              <Badge variant={c.is_active ? "success" : "outline"}>
                {c.is_active ? "Active" : "Closed"}
              </Badge>
            </button>
          ))}
        </div>
      )}

      {/* New cycle dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New Coffee Chat Cycle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Cycle name</Label>
              <Input placeholder="e.g. Fall 2025" value={form.name} onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Google Sheet ID <span className="text-muted-foreground text-xs">(optional — can add later)</span></Label>
              <Input placeholder="Paste the sheet ID from the URL" value={form.sheet_id} onChange={(e) => setForm(f => ({ ...f, sheet_id: e.target.value }))} />
              <p className="text-xs text-muted-foreground">The long string between /d/ and /edit in the Google Sheet URL.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Sender title <span className="text-muted-foreground text-xs">(shared — name comes from whoever is signed in)</span></Label>
              <Input placeholder="Director of Recruitment" value={form.sender_title} onChange={(e) => setForm(f => ({ ...f, sender_title: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewOpen(false)}>Cancel</Button>
            <Button onClick={() => createCycle.mutate()} disabled={!form.name || createCycle.isPending} loading={createCycle.isPending}>
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
