"use client";

import { useRef, useState } from "react";
import { useAppSession } from "@/hooks/session-context";
import { ChevronDown, ChevronUp, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createApi } from "@/lib/api";

type Block = { type: string; id: string; [key: string]: unknown };

interface Props {
  block: Block;
  onChange: (updated: Block) => void;
}

function Field({
  label,
  value,
  onChange,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
      ) : (
        <Input value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

function ImageUploadField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const session = useAppSession();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const api = () => createApi(session?.accessToken);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8000";
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${BACKEND}/ops/v1/assets/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.accessToken}` },
        body: formData,
      });
      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      const { public_url } = await res.json() as { public_url: string };
      onChange(public_url);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <div className="flex gap-2">
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://…"
          className="flex-1"
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-1 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted disabled:opacity-60 whitespace-nowrap"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Upload
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
      </div>
    </div>
  );
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function BlockForm({ block, onChange }: Props) {
  const set = (key: string, value: unknown) => onChange({ ...block, [key]: value });

  switch (block.type) {
    case "hero":
      return (
        <div className="space-y-3">
          <Field label="Heading" value={str(block.heading)} onChange={(v) => set("heading", v)} />
          <Field label="Subheading" value={str(block.subheading)} onChange={(v) => set("subheading", v)} />
          <Field label="CTA Label" value={str(block.cta_label)} onChange={(v) => set("cta_label", v)} />
          <Field label="CTA URL" value={str(block.cta_url)} onChange={(v) => set("cta_url", v)} />
          <ImageUploadField
            label="Background Image"
            value={str(block.image_url)}
            onChange={(v) => set("image_url", v)}
          />
        </div>
      );

    case "rich_text":
      return (
        <Field label="Content (Markdown)" value={str(block.content)} onChange={(v) => set("content", v)} multiline />
      );

    case "cta":
      return (
        <div className="space-y-3">
          <Field label="Heading" value={str(block.heading)} onChange={(v) => set("heading", v)} />
          <Field label="Body" value={str(block.body)} onChange={(v) => set("body", v)} multiline />
          <Field label="Button Label" value={str(block.button_label)} onChange={(v) => set("button_label", v)} />
          <Field label="Button URL" value={str(block.button_url)} onChange={(v) => set("button_url", v)} />
        </div>
      );

    case "team_list":
      return (
        <p className="text-sm text-muted-foreground">
          Team list pulls active members automatically. No configuration needed.
        </p>
      );

    case "event_list":
      return (
        <p className="text-sm text-muted-foreground">
          Event list pulls published events automatically.
        </p>
      );

    case "project_list":
      return (
        <p className="text-sm text-muted-foreground">
          Project list pulls current projects automatically.
        </p>
      );

    case "faq": {
      const items = Array.isArray(block.items)
        ? (block.items as { question: string; answer: string }[])
        : [];

      const setItems = (next: { question: string; answer: string }[]) =>
        set("items", next);

      const addItem = () => setItems([...items, { question: "", answer: "" }]);

      const removeItem = (i: number) =>
        setItems(items.filter((_, idx) => idx !== i));

      const moveUp = (i: number) => {
        if (i === 0) return;
        const next = [...items];
        [next[i - 1], next[i]] = [next[i], next[i - 1]];
        setItems(next);
      };

      const moveDown = (i: number) => {
        if (i === items.length - 1) return;
        const next = [...items];
        [next[i], next[i + 1]] = [next[i + 1], next[i]];
        setItems(next);
      };

      const updateItem = (
        i: number,
        key: "question" | "answer",
        value: string,
      ) =>
        setItems(
          items.map((item, idx) =>
            idx === i ? { ...item, [key]: value } : item,
          ),
        );

      return (
        <div className="space-y-3">
          <Field
            label="Section Title"
            value={str(block.title)}
            onChange={(v) => set("title", v)}
          />
          {items.length > 0 && (
            <div className="space-y-2">
              {items.map((item, i) => (
                <div key={i} className="rounded-md border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground font-medium">
                      Item {i + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveUp(i)}
                        disabled={i === 0}
                        className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ChevronUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveDown(i)}
                        disabled={i === items.length - 1}
                        className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(i)}
                        className="p-1 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <Field
                    label="Question"
                    value={item.question}
                    onChange={(v) => updateItem(i, "question", v)}
                  />
                  <Field
                    label="Answer"
                    value={item.answer}
                    onChange={(v) => updateItem(i, "answer", v)}
                    multiline
                  />
                </div>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={addItem}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <Plus className="h-3 w-3" />
            Add item
          </button>
        </div>
      );
    }

    default:
      return (
        <p className="text-sm text-muted-foreground">
          Unknown block type: <code>{block.type}</code>
        </p>
      );
  }
}
