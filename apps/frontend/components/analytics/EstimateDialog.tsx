"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useApi } from "@/hooks/use-api";
import { RACE_BUCKET_LABELS, type DemographicsSummary } from "@/lib/demographics";

type Counts = Record<string, string>;

const GENDER_FIELDS: [string, string][] = [
  ["woman", "Women"],
  ["man", "Men"],
  ["non_binary", "Non-binary"],
  ["unknown", "Unsure"],
];
const RACE_FIELDS: [string, string][] = [
  "asian", "white", "hispanic", "black", "two_or_more", "international",
  "native_american", "pacific_islander", "mena", "unknown",
].map((k) => [k, k === "unknown" ? "Unsure" : RACE_BUCKET_LABELS[k]]);

const toForm = (src: Record<string, number>, fields: [string, string][]): Counts =>
  Object.fromEntries(fields.map(([k]) => [k, src[k] ? String(Math.round(src[k])) : ""]));

const toBody = (form: Counts) =>
  Object.fromEntries(
    Object.entries(form)
      .map(([k, v]) => [k, Number.parseInt(v, 10)] as const)
      .filter(([, n]) => Number.isFinite(n) && n > 0),
  );

const total = (form: Counts) => Object.values(toBody(form)).reduce((a, b) => a + b, 0);

function Fields({ title, fields, form, setForm }: {
  title: string;
  fields: [string, string][];
  form: Counts;
  setForm: (f: Counts) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="flex w-full justify-between text-sm font-medium">
        {title}
        <span className="font-normal tabular-nums text-muted-foreground">Total {total(form)}</span>
      </legend>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {fields.map(([k, label]) => (
          <label key={k} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate text-muted-foreground">{label}</span>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              className="h-8 w-20 text-right tabular-nums"
              value={form[k]}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** E-board types in their own headcounts; they replace the name-based estimate. */
export function EstimateDialog({ estimate, active }: { estimate: DemographicsSummary["estimate"]; active: number }) {
  const api = useApi();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [gender, setGender] = useState<Counts>({});
  const [race, setRace] = useState<Counts>({});

  const save = useMutation({
    meta: { successMessage: "Estimate saved" },
    mutationFn: () => api.put("/ops/v1/demographics/estimate", { gender: toBody(gender), race: toBody(race) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["demographics", "summary"] });
      setOpen(false);
    },
  });

  const onOpenChange = (o: boolean) => {
    if (o) {
      setGender(toForm(estimate.gender, GENDER_FIELDS));
      setRace(toForm(estimate.race, RACE_FIELDS));
    }
    setOpen(o);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm"><Pencil className="mr-1 h-3.5 w-3.5" />Edit estimate</Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Estimate</DialogTitle></DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <p className="text-xs text-muted-foreground">Number of people in each group. {active} active members.</p>
          <Fields title="Gender" fields={GENDER_FIELDS} form={gender} setForm={setGender} />
          <Fields title="Race / ethnicity" fields={RACE_FIELDS} form={race} setForm={setRace} />
          <DialogFooter>
            <Button type="submit" size="sm" loading={save.isPending} disabled={!total(gender) && !total(race)}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
