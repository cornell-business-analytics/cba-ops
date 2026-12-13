"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useApi } from "@/hooks/use-api";
import type { Alumnus, MembershipDetail } from "@cba/types";

/** Eboard-only: graduate one member into the alumni database. */
export function MoveToAlumniCard({ membership }: { membership: MembershipDetail }) {
  const api = useApi();
  const qc = useQueryClient();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);

  const graduate = useMutation({
    mutationFn: () =>
      api.post<Alumnus[]>("/ops/v1/alumni/graduate", {
        membership_ids: [membership.id],
        send_email: sendEmail,
      }),
    onSuccess: async ([alum]) => {
      if (alum?.invite_error) {
        toast.warning(`${membership.user_name} moved to alumni, but the email couldn't be sent`, {
          description: "Open them in Alumni to resend.",
        });
      } else {
        toast.success(`${membership.user_name} moved to alumni${sendEmail ? " and emailed" : ""}`);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["members"] }),
        qc.invalidateQueries({ queryKey: ["alumni"] }),
      ]);
      router.push("/alumni");
    },
  });

  return (
    <div className="rounded-xl border bg-card shadow-surface p-4 space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <GraduationCap className="h-3.5 w-3.5" /> Graduated?
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Moves them to the alumni database (internal only). They leave the public team page and
            lose ops-tool access. You can undo this from Alumni.
          </p>
        </div>
        {!confirming && (
          <Button size="sm" variant="outline" className="shrink-0 whitespace-nowrap" onClick={() => setConfirming(true)}>
            Move to alumni
          </Button>
        )}
      </div>
      {confirming && (
        <div className="space-y-3 rounded-md bg-muted/40 p-3">
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
            />
            <span>
              Email {membership.user_email} asking for a personal email so we can stay in touch
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button size="sm" loading={graduate.isPending} onClick={() => graduate.mutate()}>
              Move {membership.user_name.split(" ")[0]} to alumni
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
