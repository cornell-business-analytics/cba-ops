"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppSession } from "@/hooks/session-context";
import { createApi } from "@/lib/api";
import type { MembershipDetail } from "@cba/types";

/** Eboard-only control to mark a member as studying abroad. */
export function AbroadCard({ membership }: { membership: MembershipDetail }) {
  const session = useAppSession();
  const qc = useQueryClient();
  const [location, setLocation] = useState(membership.abroad_location ?? "");

  useEffect(() => setLocation(membership.abroad_location ?? ""), [membership.abroad_location]);

  const save = useMutation({
    meta: { successMessage: "Abroad status updated" },
    mutationFn: (body: { is_abroad: boolean; abroad_location: string | null }) =>
      createApi(session?.accessToken).patch<MembershipDetail>(
        `/ops/v1/members/${membership.id}/abroad`,
        body,
      ),
    onSuccess: (updated) => {
      qc.setQueryData(["members", membership.id], updated);
      return qc.invalidateQueries({ queryKey: ["members"] });
    },
  });

  const abroad = membership.is_abroad;

  return (
    <div className="rounded-xl border bg-card shadow-surface p-4 space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Plane className="h-3.5 w-3.5" /> Abroad
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Moves this member to the Abroad section in the ops tool and on the public team page.
            Their position is kept for when they&apos;re back.
          </p>
        </div>
        <Button
          size="sm"
          variant={abroad ? "outline" : "default"}
          className="shrink-0 whitespace-nowrap"
          loading={save.isPending}
          onClick={() =>
            save.mutate({ is_abroad: !abroad, abroad_location: abroad ? null : location || null })
          }
        >
          {abroad ? "Mark as back" : "Mark as abroad"}
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <Input
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="Where? e.g. London, Spring 2027 (optional)"
          maxLength={120}
          className="h-8 text-sm"
        />
        {abroad && location !== (membership.abroad_location ?? "") && (
          <Button
            size="sm"
            variant="outline"
            loading={save.isPending}
            onClick={() => save.mutate({ is_abroad: true, abroad_location: location || null })}
          >
            Save
          </Button>
        )}
      </div>
    </div>
  );
}
