"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApi } from "@/hooks/use-api";

type Counts = { chats: number; members: number };

/** Eboard: clear every chat in this cycle that's still waiting to be scored. */
export function ClearPendingChats({ cycleId }: { cycleId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Eraser className="h-4 w-4 mr-1" /> Reset pending scores
      </Button>
      {open && <ClearDialog cycleId={cycleId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ClearDialog({ cycleId, onClose }: { cycleId: string; onClose: () => void }) {
  const api = useApi();
  const qc = useQueryClient();
  const url = `/ops/v1/my-coffee-chats/cycles/${cycleId}/clear-pending`;
  const preview = useQuery<Counts>({
    queryKey: ["clear-pending-preview", cycleId],
    queryFn: () => api.post(`${url}?dry_run=true`, {}),
    gcTime: 0,
  });
  const clear = useMutation({
    mutationFn: () => api.post<Counts>(url, {}),
    meta: { successMessage: "Pending coffee chats cleared" },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["my-coffee-chats"] }),
        qc.invalidateQueries({ queryKey: ["applicants", cycleId] }),
      ]);
      onClose();
    },
  });
  const n = preview.data?.chats ?? 0;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reset pending coffee chat scores?</DialogTitle>
        </DialogHeader>
        {preview.isLoading ? (
          <p className="text-sm text-muted-foreground">Counting…</p>
        ) : n === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is waiting to be scored in this cycle.</p>
        ) : (
          <div className="space-y-2 text-sm">
            <p>
              This removes <strong>{n} unscored chat{n === 1 ? "" : "s"}</strong> from{" "}
              <strong>{preview.data?.members} member{preview.data?.members === 1 ? "" : "s"}</strong>&apos;
              My Coffee Chats lists, so nobody has anything left to score.
            </p>
            <p className="text-muted-foreground">
              Scores already submitted, applicants and pairings all stay. Cleared chats show as “cleared” on the
              applicant list; re-pairing an applicant puts their chat back in that member&apos;s list.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={n === 0} loading={clear.isPending} onClick={() => clear.mutate()}>
            Clear {n || ""} pending
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
