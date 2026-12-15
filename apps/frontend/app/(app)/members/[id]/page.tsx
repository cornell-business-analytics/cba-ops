"use client";

import { useState, useRef, useEffect } from "react";
import Cropper from "react-easy-crop";
import type { Area } from "react-easy-crop";
import { useAppSession } from "@/hooks/session-context";
import { toast } from "sonner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Upload, CheckCircle, Clock, Loader2, Plane, XCircle } from "lucide-react";
import { AbroadCard } from "@/components/members/AbroadCard";
import { MoveToAlumniCard } from "@/components/alumni/MoveToAlumniCard";
import { DiversityCard } from "@/components/members/DiversityCard";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApi } from "@/hooks/use-api";
import { useCurrentUser } from "@/hooks/use-current-user";
import type { MembershipDetail, ProfileEditRequest } from "@cba/types";
import { SkeletonPage } from "@/components/ui/skeleton";
import { Page } from "@/components/layout/Page";
import { hasRole } from "@/lib/roles";

type ProfileFields = {
  name: string;
  email: string;
  role_title: string;
  major: string;
  grad_year: string;
  hometown: string;
  campus_involvements: string;
  professional_experience: string;
  interests: string;
  bio: string;
  linkedin_url: string;
};

const EDIT_FIELDS: { key: keyof ProfileFields; label: string; multiline?: boolean }[] = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "role_title", label: "Role Title" },
  { key: "major", label: "Major" },
  { key: "grad_year", label: "Graduation Year" },
  { key: "hometown", label: "Hometown" },
  { key: "linkedin_url", label: "LinkedIn URL" },
  { key: "campus_involvements", label: "Campus Involvements", multiline: true },
  { key: "interests", label: "Interests", multiline: true },
];


function getCroppedBlob(imageSrc: string, pixelCrop: Area): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const image = document.createElement("img");
    image.onload = () => {
      // Slightly above the backend's 800px headshot cap on purpose: it does the
      // final resize with Lanczos, which is better than what a canvas downscale
      // produces. Overshooting further just slows the upload down.
      const MIN_OUTPUT = 1024;
      const scale = Math.max(1, MIN_OUTPUT / Math.min(pixelCrop.width, pixelCrop.height));
      const outW = Math.round(pixelCrop.width * scale);
      const outH = Math.round(pixelCrop.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("No canvas context"));
      ctx.drawImage(image, pixelCrop.x, pixelCrop.y, pixelCrop.width, pixelCrop.height, 0, 0, outW, outH);
      // 0.95 out of a canvas encoder is very heavy for no visible gain; the
      // backend re-encodes to its own quality target regardless.
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Canvas is empty")), "image/jpeg", 0.9);
    };
    image.onerror = reject;
    image.src = imageSrc;
  });
}

function statusVariant(status: string) {
  if (status === "approved") return "success" as const;
  if (status === "rejected") return "destructive" as const;
  if (status === "superseded") return "secondary" as const;
  return "warning" as const;
}

function statusIcon(status: string) {
  if (status === "approved") return CheckCircle;
  if (status === "rejected") return XCircle;
  if (status === "superseded") return CheckCircle;
  return Clock;
}

export default function MemberProfilePage() {
  const { id } = useParams<{ id: string }>();
  const session = useAppSession();
  const { data: currentUser } = useCurrentUser();
  const qc = useQueryClient();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [adjustingCrop, setAdjustingCrop] = useState(false);
  const [pasteUrl, setPasteUrl] = useState("");
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [professionalIsInterests, setProfessionalIsInterests] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);

  const api = useApi();

  const isDirectorOrAbove = hasRole(currentUser?.role, "director");
  const isEboard = currentUser?.role === "eboard";
  const isSocialDirector =
    currentUser?.role_title?.toLowerCase().includes("social director") ?? false;

  const { data: membership, isLoading } = useQuery<MembershipDetail>({
    queryKey: ["members", id],
    queryFn: () => api.get(`/ops/v1/members/${id}`),
    enabled: !!session?.accessToken,
    // Opening a profile from the directory: show the row we already have
    // instantly, then refresh it in the background.
    placeholderData: () =>
      qc.getQueryData<MembershipDetail[]>(["members"])?.find((m) => m.id === id),
  });

  useEffect(() => {
    if (membership) setProfessionalIsInterests(membership.professional_is_interests ?? false);
  }, [membership?.professional_is_interests]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: editRequests = [] } = useQuery<ProfileEditRequest[]>({
    queryKey: ["edit-requests"],
    queryFn: () => api.get("/ops/v1/edit-requests?pending_only=false"),
    enabled: !!session?.accessToken && isDirectorOrAbove,
  });

  const isOwnProfile = currentUser?.id === membership?.user_id;
  const canDirectEdit = isDirectorOrAbove || isSocialDirector;
  const canRequestEdit = isOwnProfile && !canDirectEdit;
  const isReadOnly = !canDirectEdit && !isOwnProfile;

  const { register, handleSubmit, formState: { isDirty } } = useForm<ProfileFields>({
    values: membership
      ? {
          name: membership.user_name ?? "",
          email: membership.user_email ?? "",
          role_title: membership.role_title ?? "",
          major: membership.major ?? "",
          grad_year: membership.grad_year ?? "",
          hometown: membership.hometown ?? "",
          campus_involvements: membership.campus_involvements ?? "",
          professional_experience: membership.professional_experience ?? "",
          interests: membership.interests ?? "",
          bio: membership.bio ?? "",
          linkedin_url: membership.linkedin_url ?? "",
        }
      : undefined,
  });

  const directUpdate = useMutation({
    meta: { successMessage: "Changes saved" },
    mutationFn: (data: Partial<ProfileFields> | Record<string, unknown>) =>
      api.patch(`/ops/v1/members/${id}`, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["members", id] }),
  });

  const deleteMembership = useMutation({
    mutationFn: () =>
      api.delete(`/ops/v1/members/${id}`),
    onSuccess: () => router.push("/members"),
  });

  const toggleProfessionalIsInterests = () => {
    const next = !professionalIsInterests;
    setProfessionalIsInterests(next);
    if (canDirectEdit) {
      directUpdate.mutate({ professional_is_interests: next });
    } else if (canRequestEdit) {
      requestEdit.mutate({ professional_is_interests: next } as never);
    }
  };

  const requestEdit = useMutation({
    mutationFn: (changes: Partial<ProfileFields>) =>
      api.post<ProfileEditRequest>(`/ops/v1/members/${id}/edit-requests`, { changes }),
    onSuccess: (req) => {
      toast.success(
        req.submission_count > 1 ? "Added to your pending request" : "Sent for review",
        req.submission_count > 1 ? { description: "Your latest values are the ones that will be reviewed." } : undefined,
      );
      return qc.invalidateQueries({ queryKey: ["edit-requests"] });
    },
  });

  const reviewRequest = useMutation({
    mutationFn: ({ reqId, status, note }: { reqId: string; status: string; note?: string }) =>
      api.patch(`/ops/v1/edit-requests/${reqId}/review`, { status, reviewer_note: note }),
    onSuccess: (_data, { status }) => {
      toast.success(status === "approved" ? "Changes approved" : "Request rejected");
      qc.invalidateQueries({ queryKey: ["edit-requests"] });
      qc.invalidateQueries({ queryKey: ["members", id] });
    },
  });

  const onSubmit = (data: ProfileFields) => {
    const changes: Partial<ProfileFields> = {};
    const membershipRecord = membership as unknown as Record<string, unknown>;
    const originals: Record<string, unknown> = {
      ...membershipRecord,
      name: membership?.user_name ?? null,
      email: membership?.user_email ?? null,
    };
    for (const key of Object.keys(data) as (keyof ProfileFields)[]) {
      const val = data[key] || null;
      if (val !== (originals[key] ?? null)) {
        (changes as Record<string, unknown>)[key] = val;
      }
    }
    if (canDirectEdit) {
      directUpdate.mutate(changes);
    } else if (canRequestEdit) {
      requestEdit.mutate(changes);
    }
  };

  const setHeadshotUrl = useMutation({
    meta: { successMessage: "Headshot updated" },
    mutationFn: (url: string) =>
      api.patch(`/ops/v1/members/${id}/headshot`, { headshot_url: url }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members", id] });
      setPasteUrl("");
      setShowUrlInput(false);
    },
  });

  const updateFocalPoint = useMutation({
    mutationFn: ({ x, y }: { x: number; y: number }) =>
      api.patch(`/ops/v1/members/${id}/headshot`, { headshot_focal_x: x, headshot_focal_y: y }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["members", id] }),
  });

  const handleFocalClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    updateFocalPoint.mutate({ x, y });
  };

  const handleHeadshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCropSrc(reader.result as string);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleCropConfirm = async () => {
    if (!cropSrc || !croppedAreaPixels) return;
    setUploading(true);
    setUploadError(null);
    const src = cropSrc;
    const pixels = croppedAreaPixels;
    setCropSrc(null);
    try {
      const blob = await getCroppedBlob(src, pixels);
      const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8000";
      const formData = new FormData();
      formData.append("file", blob, "headshot.jpg");
      // Headshots render as a 25vw grid cell, never full-bleed. Website images
      // are stored much larger, and with Next.js image optimization off that
      // difference is what a visitor actually downloads.
      formData.append("purpose", "headshot");
      const res = await fetch(`${BACKEND}/ops/v1/assets/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.accessToken}` },
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
        throw new Error(err.detail ?? `Upload failed (${res.status})`);
      }
      const { public_url } = (await res.json()) as { public_url: string };
      await api.patch(`/ops/v1/members/${id}/headshot`, { headshot_url: public_url });
      qc.invalidateQueries({ queryKey: ["members", id] });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const memberEditRequests = editRequests.filter((r) => r.membership_id === id);

  if (isLoading) return <SkeletonPage />;
  if (!membership) return <div className="p-6 text-sm text-muted-foreground">Member not found.</div>;

  return (
    <Page width="narrow">
      <button
        onClick={() => router.back()}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Members
      </button>

      {/* Header */}
      <div className="flex items-start gap-4">
        {/* Headshot */}
        <div className="relative group flex-shrink-0">
          <div className="w-20 h-20 rounded-full bg-muted overflow-hidden border">
            {membership.headshot_url ? (
              <Image src={membership.headshot_url} alt={membership.user_name} fill className="object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-2xl font-semibold text-muted-foreground">
                {membership.user_name[0]}
              </div>
            )}
          </div>
          {(canDirectEdit || canRequestEdit) && (
            <>
              <button
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className={`absolute inset-0 rounded-full bg-black/40 text-white transition-opacity flex items-center justify-center ${
                  uploading ? "opacity-100 cursor-wait" : "opacity-0 group-hover:opacity-100"
                }`}
              >
                {uploading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Upload className="h-5 w-5" />
                )}
              </button>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleHeadshotChange} />
            </>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight">{membership.user_name}</h1>
          <p className="text-sm text-muted-foreground">{membership.user_email}</p>
          <p className="text-sm text-muted-foreground mt-0.5">{membership.role_title}</p>
          {uploadError && (
            <p className="mt-1 text-xs text-destructive">{uploadError}</p>
          )}
          {(canDirectEdit || canRequestEdit) && (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {membership.headshot_url && (
                <button
                  onClick={() => setAdjustingCrop((v) => !v)}
                  className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
                >
                  {adjustingCrop ? "Done adjusting" : "Adjust crop"}
                </button>
              )}
              <button
                onClick={() => setShowUrlInput((v) => !v)}
                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
              >
                {showUrlInput ? "Cancel" : "Paste URL"}
              </button>
            </div>
          )}
          {showUrlInput && (
            <div className="mt-2 flex gap-2">
              <Input
                value={pasteUrl}
                onChange={(e) => setPasteUrl(e.target.value)}
                placeholder="https://..."
                className="h-7 text-xs"
              />
              <Button
                size="sm"
                className="h-7 text-xs px-3"
                disabled={!pasteUrl.trim() || setHeadshotUrl.isPending}
                onClick={() => setHeadshotUrl.mutate(pasteUrl.trim())}
              >
                Set
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col items-end gap-1.5">
          {membership.is_abroad && (
            <Badge variant="info" className="gap-1">
              <Plane className="h-3 w-3" />
              Abroad{membership.abroad_location ? ` · ${membership.abroad_location}` : ""}
            </Badge>
          )}
          {isReadOnly && <Badge variant="outline">View only</Badge>}
        </div>
      </div>

      {/* Focal point picker */}
      {adjustingCrop && membership.headshot_url && (
        <div className="rounded-xl border bg-card shadow-surface p-4 space-y-2">
          <p className="text-sm font-semibold">Adjust crop</p>
          <p className="text-xs text-muted-foreground">Click anywhere on the photo to set where it centers in the card.</p>
          <div
            className="relative w-full overflow-hidden rounded-md cursor-crosshair"
            style={{ aspectRatio: "3 / 2" }}
            onClick={handleFocalClick}
          >
            <Image
              src={membership.headshot_url}
              alt=""
              fill
              className="object-cover select-none"
              style={{ objectPosition: `${membership.headshot_focal_x}% ${membership.headshot_focal_y}%` }}
              draggable={false}
            />
            {/* Focal point dot */}
            <div
              className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow pointer-events-none"
              style={{
                left: `${membership.headshot_focal_x}%`,
                top: `${membership.headshot_focal_y}%`,
                background: "rgba(255,255,255,0.4)",
              }}
            />
          </div>
          <p
            className={`flex items-center gap-1.5 text-xs text-muted-foreground transition-opacity duration-200 ${
              updateFocalPoint.isPending ? "opacity-100" : "opacity-0"
            }`}
            aria-live="polite"
          >
            <Loader2 className="h-3 w-3 animate-spin" /> Saving focus point
          </p>
        </div>
      )}

      {/* Profile form */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="rounded-xl border bg-card shadow-surface p-4 space-y-4">
          <h2 className="text-sm font-semibold">Profile</h2>
          <div className="grid grid-cols-2 gap-4">
            {EDIT_FIELDS.map(({ key, label, multiline }) => (
              <div key={key} className={`space-y-1 ${multiline ? "col-span-2" : ""}`}>
                <Label className="text-xs">{label}</Label>
                {multiline ? (
                  <textarea
                    {...register(key)}
                    disabled={isReadOnly}
                    rows={3}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                ) : (
                  <Input {...register(key)} disabled={isReadOnly} />
                )}
              </div>
            ))}

            {/* Professional experience / interests toggle */}
            <div className="col-span-2 space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs">
                  {professionalIsInterests ? "Professional Interests" : "Professional Experience"}
                </Label>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={toggleProfessionalIsInterests}
                    className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    Switch to {professionalIsInterests ? "Experience" : "Professional Interests"}
                  </button>
                )}
              </div>
              <textarea
                {...register("professional_experience")}
                disabled={isReadOnly}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>
          </div>
        </div>

        {/* Active status — directors+ */}
        {canDirectEdit && (
          <div className="rounded-xl border bg-card shadow-surface p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Member status</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Inactive members are hidden from the website and excluded from analytics.
              </p>
            </div>
            <button
              type="button"
              onClick={() => directUpdate.mutate({ is_active: !membership.is_active } as never)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                membership.is_active ? "bg-green-600" : "bg-muted-foreground/30"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-card shadow transition-transform ${
                  membership.is_active ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        )}

        {/* Hide from website — directors+ */}
        {canDirectEdit && (
          <div className="rounded-xl border bg-card shadow-surface p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Hide from website</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Temporarily hides this member from the public team page while their profile is being set up.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                directUpdate.mutate({
                  website_role: membership.website_role === "hidden" ? null : "hidden",
                } as never)
              }
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                membership.website_role === "hidden" ? "bg-orange-500" : "bg-muted-foreground/30"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-card shadow transition-transform ${
                  membership.website_role === "hidden" ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        )}

        {/* Website section — eboard only */}
        {isEboard && (
          <div className="rounded-xl border bg-card shadow-surface p-4 space-y-2">
            <h2 className="text-sm font-semibold">Website</h2>
            <p className="text-xs text-muted-foreground">Controls which section this member appears in on the public team page. Independent of their ops tool role.</p>
            <div className="flex items-center gap-3 pt-1">
              <Label className="text-xs w-28 shrink-0">Team page section</Label>
              <Select
                value={membership.website_role ?? "default"}
                onValueChange={(v) => {
                  directUpdate.mutate({ website_role: v === "default" ? null : v } as never);
                }}
              >
                <SelectTrigger className="w-52 h-8 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default (use tool role)</SelectItem>
                  <SelectItem value="eboard">Executive Board</SelectItem>
                  <SelectItem value="director">Directors & PMs — Director</SelectItem>
                  <SelectItem value="pm">Directors & PMs — Project Manager</SelectItem>
                  <SelectItem value="analyst">Analysts</SelectItem>
                  <SelectItem value="hidden">Hidden (not on website)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        {/* Your own optional diversity answers — private to you */}
        {isOwnProfile && <DiversityCard />}

        {/* Abroad — eboard only */}
        {isEboard && <AbroadCard membership={membership} />}

        {/* Graduation — eboard only */}
        {isEboard && membership.is_active && <MoveToAlumniCard membership={membership} />}

        {/* Delete — eboard only */}
        {isEboard && (
          <div className="rounded-lg border border-destructive/30 bg-card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-destructive">Danger zone</h2>
            {confirmDelete ? (
              <div className="flex items-center gap-3">
                <p className="text-xs text-muted-foreground flex-1">
                  This permanently removes the membership record. Are you sure?
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={deleteMembership.isPending}
                  onClick={() => deleteMembership.mutate()}
                  loading={deleteMembership.isPending}
                >
                  Yes, delete
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setConfirmDelete(true)}
              >
                Delete member
              </Button>
            )}
          </div>
        )}

        {!isReadOnly && (
          <div className="flex justify-end gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={!isDirty}
              loading={directUpdate.isPending || requestEdit.isPending}
            >
              {canDirectEdit ? "Save changes" : "Submit for review"}
            </Button>
          </div>
        )}

      </form>

      {cropSrc && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-card rounded-xl shadow-xl w-full max-w-sm overflow-hidden">
            <div className="px-4 py-3 border-b">
              <p className="font-semibold text-sm">Crop headshot</p>
              <p className="text-xs text-muted-foreground mt-0.5">Drag to reposition · pinch or use slider to zoom</p>
            </div>
            <div className="relative w-full" style={{ height: 300 }}>
              <Cropper
                image={cropSrc}
                crop={crop}
                zoom={zoom}
                aspect={1}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={(_: Area, pixels: Area) => setCroppedAreaPixels(pixels)}
              />
            </div>
            <div className="px-4 py-3 border-t space-y-3">
              <input
                type="range"
                min={1}
                max={3}
                step={0.01}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-full"
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setCropSrc(null)}>Cancel</Button>
                <Button size="sm" onClick={handleCropConfirm} disabled={uploading} loading={uploading}>
                  Crop & Upload
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pending edit requests (directors only) */}
      {isDirectorOrAbove && memberEditRequests.length > 0 && (
        <div className="rounded-xl border bg-card shadow-surface overflow-hidden">
          <div className="px-4 py-3 border-b">
            <h2 className="text-sm font-semibold">Edit Requests</h2>
          </div>
          <div className="divide-y">
            {memberEditRequests.map((req) => {
              const Icon = statusIcon(req.status);
              return (
                <div key={req.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <Badge variant={statusVariant(req.status)}>
                      <Icon className="mr-1 h-3 w-3" />
                      {req.status}
                    </Badge>
                    {req.status === "pending" && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => reviewRequest.mutate({ reqId: req.id, status: "rejected" })}
                          disabled={reviewRequest.isPending}
                        >
                          Reject
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => reviewRequest.mutate({ reqId: req.id, status: "approved" })}
                          disabled={reviewRequest.isPending}
                        >
                          Approve
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground space-y-0.5">
                    {Object.entries(req.changes).map(([field, value]) => (
                      <div key={field}>
                        <span className="font-medium">{field}</span>
                        {": "}
                        <span>{String(value)}</span>
                      </div>
                    ))}
                  </div>
                  {req.reviewer_note && (
                    <p className="text-xs text-muted-foreground italic">{req.reviewer_note}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Page>
  );
}
