"use client";

import { useState, useEffect } from "react";
import { useAppSession } from "@/hooks/session-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, MapPin, ArrowUp, ArrowDown, Link as LinkIcon } from "lucide-react";
import { useForm, useFieldArray } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createApi } from "@/lib/api";
import type { Event, RecruitmentStep } from "@cba/types";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Page } from "@/components/layout/Page";

type EventForm = {
  title: string;
  slug: string;
  description: string;
  location: string;
  event_date: string;
  type: string;
  is_published: boolean;
  is_pinned: boolean;
  unpublish_at: string;
  link_url: string;
  link_label: string;
};

const EVENT_TYPES = ["recruitment", "workshop", "speaker", "social", "other"];

function toSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

function formatEventDate(iso: string) {
  const d = new Date(iso);
  return {
    month: d.toLocaleString("en-US", { month: "short" }).toUpperCase(),
    day: d.getDate(),
    weekday: d.toLocaleString("en-US", { weekday: "short" }),
    time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
  };
}

function EventRow({
  event,
  onEdit,
  onDelete,
}: {
  event: Event;
  onEdit: (e: Event) => void;
  onDelete: (id: string) => void;
}) {
  const { month, day, weekday, time } = formatEventDate(event.event_date);
  return (
    <div className="flex items-start gap-4 px-5 py-4 hover:bg-muted/30 transition-colors group">
      <div className="w-12 shrink-0 text-center">
        <p className="text-[10px] font-semibold tracking-widest text-muted-foreground leading-none">
          {month}
        </p>
        <p className="text-2xl font-bold tabular-nums leading-tight">{day}</p>
        <p className="text-[10px] text-muted-foreground">{weekday}</p>
      </div>

      <div className="flex-1 min-w-0">
        <p className="font-medium leading-snug">{event.title}</p>
        <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
          <span>{time}</span>
          {event.location && (
            <span className="flex items-center gap-1">
              <MapPin className="h-3 w-3" />
              {event.location}
            </span>
          )}
          {event.link_url && (
            <a
              href={event.link_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 hover:text-foreground hover:underline"
            >
              <LinkIcon className="h-3 w-3" />
              {event.link_label ?? "Link"}
            </a>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <Badge variant="secondary" className="capitalize text-xs">
          {event.type}
        </Badge>
        {event.is_pinned && event.is_published ? (
          <Badge variant="default" className="text-xs bg-violet-600 hover:bg-violet-600">Pinned</Badge>
        ) : (
          <Badge variant={event.is_published ? "success" : "outline"} className="text-xs">
            {event.is_published ? "Published" : "Draft"}
          </Badge>
        )}
        {event.unpublish_at && (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            unpublishes {new Date(event.unpublish_at).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
          </span>
        )}
        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onEdit(event)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 text-destructive hover:text-destructive"
            onClick={() => confirm("Delete this event?") && onDelete(event.id)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function EventGroup({
  label,
  events,
  onEdit,
  onDelete,
}: {
  label: string;
  events: Event[];
  onEdit: (e: Event) => void;
  onDelete: (id: string) => void;
}) {
  if (events.length === 0) return null;
  return (
    <div>
      <p className="px-5 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide bg-muted/40 border-b">
        {label} · {events.length}
      </p>
      <div className="divide-y">
        {events.map((e) => (
          <EventRow key={e.id} event={e} onEdit={onEdit} onDelete={onDelete} />
        ))}
      </div>
    </div>
  );
}

export default function EventsPage() {
  const session = useAppSession();
  const qc = useQueryClient();
  const api = () => createApi(session?.accessToken);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Event | null>(null);
  const { register, handleSubmit, setValue, watch, reset } = useForm<EventForm>();

  const titleValue = watch("title", "");

  const { data: events = [], isLoading } = useQuery<Event[]>({
    queryKey: ["events"],
    queryFn: () => api().get("/ops/v1/events"),
    enabled: !!session?.accessToken,
  });

  const save = useMutation({
    meta: { successMessage: "Event saved", inlineError: true },
    mutationFn: (data: EventForm) => {
      const toUtc = (val: string) => val ? new Date(val).toISOString() : val;
      const payload = {
        ...data,
        event_date: toUtc(data.event_date),
        unpublish_at: data.unpublish_at ? toUtc(data.unpublish_at) : null,
      };
      return editing
        ? api().patch(`/ops/v1/events/${editing.id}`, payload)
        : api().post("/ops/v1/events", payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["events"] });
      setOpen(false);
      reset();
      setEditing(null);
    },
  });

  const remove = useMutation({
    meta: { successMessage: "Event deleted" },
    mutationFn: (id: string) => api().delete(`/ops/v1/events/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });

  function openNew() {
    setEditing(null);
    reset({ title: "", slug: "", description: "", location: "", event_date: "", type: "recruitment", is_published: false, is_pinned: false, unpublish_at: "", link_url: "", link_label: "" });
    setOpen(true);
  }

  function openEdit(event: Event) {
    setEditing(event);
    reset({
      title: event.title,
      slug: event.slug,
      description: event.description ?? "",
      location: event.location ?? "",
      event_date: toLocalInput(event.event_date),
      type: event.type,
      is_published: event.is_published,
      is_pinned: event.is_pinned,
      unpublish_at: event.unpublish_at ? toLocalInput(event.unpublish_at) : "",
      link_url: event.link_url ?? "",
      link_label: event.link_label ?? "",
    });
    setOpen(true);
  }

  // Recruitment settings
  const { data: steps = [] } = useQuery<RecruitmentStep[]>({
    queryKey: ["recruitment-steps"],
    queryFn: () => api().get("/ops/v1/settings/recruitment-steps"),
    enabled: !!session?.accessToken,
  });

  type StepsForm = { steps: RecruitmentStep[] };
  const stepsForm = useForm<StepsForm>({ values: { steps } });
  const { fields, append, remove: removeStep, move } = useFieldArray({ control: stepsForm.control, name: "steps" });

  const saveSteps = useMutation({
    meta: { successMessage: "Steps saved" },
    mutationFn: (data: StepsForm) => api().put("/ops/v1/settings/recruitment-steps", data.steps),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["recruitment-steps"] }),
  });

  const { data: noEventsData } = useQuery<{ message: string }>({
    queryKey: ["recruitment-no-events-message"],
    queryFn: () => api().get("/ops/v1/settings/recruitment-no-events-message"),
    enabled: !!session?.accessToken,
  });
  const [noEventsMessage, setNoEventsMessage] = useState("");
  useEffect(() => {
    if (noEventsData?.message !== undefined) setNoEventsMessage(noEventsData.message);
  }, [noEventsData]);

  const saveMessage = useMutation({
    meta: { successMessage: "Message saved" },
    mutationFn: () => api().put("/ops/v1/settings/recruitment-no-events-message", { message: noEventsMessage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["recruitment-no-events-message"] }),
  });

  const now = new Date();
  const upcoming = events
    .filter((e) => new Date(e.event_date) >= now)
    .sort((a, b) => new Date(a.event_date).getTime() - new Date(b.event_date).getTime());
  const past = events
    .filter((e) => new Date(e.event_date) < now)
    .sort((a, b) => new Date(b.event_date).getTime() - new Date(a.event_date).getTime());

  return (
    <Page>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Events</h1>
          {!isLoading && upcoming.length > 0 && (
            <p className="text-sm text-muted-foreground mt-0.5">
              {upcoming.length} upcoming
            </p>
          )}
        </div>
        <Dialog
          open={open}
          onOpenChange={(v) => {
            setOpen(v);
            if (!v) { reset(); setEditing(null); }
          }}
        >
          <DialogTrigger asChild>
            <Button size="sm" onClick={openNew}>
              <Plus className="h-4 w-4 mr-1" />
              New event
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editing ? "Edit event" : "New event"}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit((d) => save.mutate(d))} className="space-y-3 mt-2">
              <div className="space-y-1">
                <Label>Title</Label>
                <Input
                  {...register("title", { required: true })}
                  placeholder="Fall Info Session"
                  onChange={(e) => {
                    setValue("title", e.target.value);
                    if (!editing) setValue("slug", toSlug(e.target.value));
                  }}
                />
              </div>
              {!editing && (
                <div className="space-y-1">
                  <Label>Slug <span className="text-xs text-muted-foreground">(URL path, auto-generated)</span></Label>
                  <Input {...register("slug", { required: true })} placeholder="fall-info-session" />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Date & Time</Label>
                  <Input type="datetime-local" {...register("event_date", { required: true })} />
                </div>
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select
                    onValueChange={(v) => setValue("type", v)}
                    defaultValue={editing?.type ?? "recruitment"}
                  >
                    <SelectTrigger><SelectValue placeholder="Type" /></SelectTrigger>
                    <SelectContent>
                      {EVENT_TYPES.map((t) => (
                        <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Location</Label>
                <Input {...register("location")} placeholder="Klarman Hall 120" />
              </div>
              <div className="space-y-1">
                <Label>Description</Label>
                <textarea
                  {...register("description")}
                  rows={3}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  placeholder="Event description…"
                />
                <p className="text-xs text-muted-foreground">
                  Links pasted here become clickable on the website automatically.
                </p>
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <div className="space-y-1">
                  <Label>
                    Link <span className="text-xs text-muted-foreground">(optional)</span>
                  </Label>
                  <Input
                    {...register("link_url")}
                    placeholder="forms.gle/abc123 or https://cornell.zoom.us/j/…"
                  />
                </div>
                <div className="space-y-1">
                  <Label>
                    Button text <span className="text-xs text-muted-foreground">(optional)</span>
                  </Label>
                  <Input {...register("link_label")} placeholder="RSVP" className="w-36" />
                </div>
              </div>
              <p className="-mt-1 text-xs text-muted-foreground">
                Shown as a button on the public event listing. https:// is added for you if you leave it off.
              </p>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input type="checkbox" id="published" {...register("is_published")} />
                  <Label htmlFor="published">Published on website</Label>
                </div>
                <div className="flex items-center gap-2">
                  <input type="checkbox" id="pinned" {...register("is_pinned")} />
                  <Label htmlFor="pinned">Pin — keep visible after event date passes</Label>
                </div>
              </div>
              <div className="space-y-1">
                <Label>
                  Auto-unpublish <span className="text-xs text-muted-foreground">(optional)</span>
                </Label>
                <Input type="datetime-local" {...register("unpublish_at")} />
                <p className="text-xs text-muted-foreground">
                  If set, the event stops showing on the public website after this date and time.
                </p>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                {save.error instanceof Error && (
                  <p className="flex-1 text-xs text-destructive">{save.error.message}</p>
                )}
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={save.isPending} loading={save.isPending}>
                  Save
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <SkeletonRows rows={4} className="rounded-xl border bg-card shadow-surface" />
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No events yet.</p>
      ) : (
        <div className="rounded-xl border bg-card shadow-surface overflow-hidden">
          <EventGroup label="Upcoming" events={upcoming} onEdit={openEdit} onDelete={(id) => remove.mutate(id)} />
          {upcoming.length === 0 && past.length > 0 && (
            <p className="px-5 py-4 text-sm text-muted-foreground">No upcoming events.</p>
          )}
          <EventGroup label="Past" events={past} onEdit={openEdit} onDelete={(id) => remove.mutate(id)} />
        </div>
      )}

      {/* Recruitment page settings */}
      <div className="border-t pt-6 space-y-6 max-w-2xl">
        <div>
          <h2 className="text-lg font-semibold">Recruitment Page Settings</h2>
          <p className="text-sm text-muted-foreground">Controls what appears on the public recruitment page.</p>
        </div>

        {/* No-events message */}
        <div className="space-y-2">
          <Label>No Events Message</Label>
          <p className="text-xs text-muted-foreground">Shown when there are no upcoming events listed.</p>
          <Textarea
            value={noEventsMessage}
            onChange={(e) => setNoEventsMessage(e.target.value)}
            placeholder="e.g. Applications open Fall 2026 — check back soon!"
            rows={3}
          />
          <div className="flex items-center gap-3">
            <Button size="sm" onClick={() => saveMessage.mutate()} disabled={saveMessage.isPending} loading={saveMessage.isPending}>
              Save message
            </Button>
            {saveMessage.isSuccess && <span className="text-sm text-muted-foreground">Saved.</span>}
          </div>
        </div>

        {/* Process steps */}
        <div className="space-y-3">
          <div>
            <Label>Recruitment Process Steps</Label>
            <p className="text-xs text-muted-foreground mt-0.5">These steps appear on the public recruitment page.</p>
          </div>
          <form onSubmit={stepsForm.handleSubmit((d) => saveSteps.mutate(d))} className="space-y-3">
            <ol className="space-y-2">
              {fields.map((field, i) => (
                <li key={field.id} className="flex gap-3 items-start rounded-xl border bg-card shadow-surface p-3">
                  <div className="flex-1 space-y-2">
                    <div className="flex gap-2">
                      <div className="w-16 shrink-0">
                        <Input {...stepsForm.register(`steps.${i}.step_number`)} placeholder="#" className="text-center" />
                      </div>
                      <Input {...stepsForm.register(`steps.${i}.title`, { required: true })} placeholder="Step title" />
                    </div>
                    <Textarea {...stepsForm.register(`steps.${i}.desc`)} placeholder="Brief description (optional)" rows={3} className="resize-y" />
                    <div className="flex gap-2">
                      <Input {...stepsForm.register(`steps.${i}.link_url`)} placeholder="Link URL (optional, e.g. forms.gle/…)" className="flex-1" />
                      <Input {...stepsForm.register(`steps.${i}.link_label`)} placeholder="Button label" className="w-36 shrink-0" />
                    </div>
                  </div>
                  <div className="flex gap-0.5 shrink-0">
                    <Button type="button" variant="ghost" size="sm" onClick={() => move(i, i - 1)} disabled={i === 0} className="h-7 w-7 p-0">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => move(i, i + 1)} disabled={i === fields.length - 1} className="h-7 w-7 p-0">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => removeStep(i)} className="h-7 w-7 p-0 text-destructive hover:text-destructive">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
            <Button type="button" variant="outline" size="sm" onClick={() => append({ title: "", desc: "", step_number: "", link_url: "", link_label: "" })}>
              <Plus className="h-4 w-4 mr-1" /> Add step
            </Button>
            <div className="flex items-center gap-3">
              <Button type="submit" size="sm" disabled={saveSteps.isPending} loading={saveSteps.isPending}>
                Save steps
              </Button>
              {saveSteps.isSuccess && <span className="text-sm text-muted-foreground">Saved.</span>}
            </div>
          </form>
        </div>
      </div>
    </Page>
  );
}
