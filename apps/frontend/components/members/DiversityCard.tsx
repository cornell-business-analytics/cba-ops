"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/utils";
import {
  GENDER_LABELS,
  RACE_LABELS,
  type Gender,
  type MyDemographics,
  type RaceAnswer,
} from "@/lib/demographics";

const EMPTY: MyDemographics = { gender: null, race: [], is_international: null };

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs transition-colors",
        on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

/** Shown only on your own profile. Answers are private: e-board sees totals only. */
export function DiversityCard() {
  const api = useApi();
  const qc = useQueryClient();
  const { data } = useQuery<MyDemographics>({
    queryKey: ["demographics", "me"],
    queryFn: () => api.get("/ops/v1/demographics/me"),
  });
  const [form, setForm] = useState<MyDemographics>(EMPTY);
  useEffect(() => { if (data) setForm(data); }, [data]);

  const save = useMutation({
    meta: { successMessage: "Saved privately" },
    mutationFn: (body: MyDemographics) => api.put<MyDemographics>("/ops/v1/demographics/me", body),
    onSuccess: (saved) => qc.setQueryData(["demographics", "me"], saved),
  });

  const toggleRace = (r: RaceAnswer) =>
    setForm((f) => {
      if (r === "prefer_not") return { ...f, race: f.race.includes(r) ? [] : [r] };
      const rest = f.race.filter((x) => x !== "prefer_not");
      return { ...f, race: rest.includes(r) ? rest.filter((x) => x !== r) : [...rest, r] };
    });

  const dirty = JSON.stringify(form) !== JSON.stringify(data ?? EMPTY);
  const hasAnswers = !!data && (data.gender !== null || data.race.length > 0 || data.is_international !== null);

  return (
    <div id="diversity" className="scroll-mt-20 space-y-4 rounded-xl border bg-card p-4 shadow-surface">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Lock className="h-3.5 w-3.5" /> Diversity information
          <span className="font-normal text-muted-foreground">· optional</span>
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Only you can see your answers. E-board sees club-wide totals, never who answered what, and
          any group smaller than 3 is hidden. Skip anything you like.
        </p>
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium text-muted-foreground">Gender</legend>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(GENDER_LABELS) as Gender[]).map((g) => (
            <Chip key={g} on={form.gender === g} onClick={() => setForm((f) => ({ ...f, gender: f.gender === g ? null : g }))}>
              {GENDER_LABELS[g]}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium text-muted-foreground">Race / ethnicity (choose all that apply)</legend>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(RACE_LABELS) as RaceAnswer[]).map((r) => (
            <Chip key={r} on={form.race.includes(r)} onClick={() => toggleRace(r)}>
              {RACE_LABELS[r]}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium text-muted-foreground">International student?</legend>
        <div className="flex flex-wrap gap-1.5">
          {([["Yes", true], ["No", false]] as const).map(([label, v]) => (
            <Chip
              key={label}
              on={form.is_international === v}
              onClick={() => setForm((f) => ({ ...f, is_international: f.is_international === v ? null : v }))}
            >
              {label}
            </Chip>
          ))}
        </div>
      </fieldset>

      <div className="flex items-center gap-2">
        <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(form)}>
          Save
        </Button>
        {hasAnswers && (
          <Button size="sm" variant="ghost" loading={save.isPending} onClick={() => { setForm(EMPTY); save.mutate(EMPTY); }}>
            Clear my answers
          </Button>
        )}
      </div>
    </div>
  );
}
