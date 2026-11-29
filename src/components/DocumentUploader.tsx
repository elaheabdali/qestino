"use client";

import { CheckCircle2, Crop, FileText, Loader2, Trash2, UploadCloud, XCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import {
  dataUrlByteSize,
  validateDocument,
  type CreditDocument,
  type DocumentKind,
} from "@/lib/credit";

export type UiDocument = Omit<CreditDocument, "dataUrl"> & { dataUrl?: string };

type UploadState = "idle" | "validating" | "uploading" | "done" | "error";

const DOC_ERROR_KEYS: Record<string, string> = {
  unsupported_mime: "unsupported_mime",
  too_large: "too_large",
  empty: "empty",
  upload_failed: "upload_failed",
  data_url_mismatch: "upload_failed",
  size_mismatch: "upload_failed",
  not_editable: "upload_failed",
  read_failed: "upload_failed",
};

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

/** Center-square crop dialog for the national card photo (dependency-free canvas). */
function CropDialog({
  imageUrl,
  onCancel,
  onConfirm,
}: {
  imageUrl: string;
  onCancel: () => void;
  onConfirm: (dataUrl: string) => void;
}) {
  const t = useTranslations("Credit");
  const [zoom, setZoom] = useState(1);
  const imgRef = useRef<HTMLImageElement>(null);

  function confirm() {
    const img = imgRef.current;
    if (!img) return;
    const side = Math.min(img.naturalWidth, img.naturalHeight) / zoom;
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 800;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, 800, 800);
    onConfirm(canvas.toDataURL("image/jpeg", 0.85));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/60 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-3xl border border-border bg-surface p-5">
        <h3 className="flex items-center gap-2 font-bold">
          <Crop className="h-5 w-5 text-teal" />
          {t("cropTitle")}
        </h3>
        <p className="mt-1 text-sm text-muted">{t("cropHint")}</p>
        <div className="relative mx-auto mt-4 aspect-square w-64 overflow-hidden rounded-2xl border border-border bg-background">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={imageUrl}
            alt={t("cropTitle")}
            className="h-full w-full object-cover"
            style={{ transform: `scale(${zoom})` }}
          />
          <div className="pointer-events-none absolute inset-0 border-2 border-dashed border-accent" />
        </div>
        <label className="mt-4 block text-sm text-muted">
          {t("cropZoom")}
          <input
            type="range"
            min={1}
            max={2.5}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="mt-2 w-full accent-[#0e7c7b]"
          />
        </label>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={confirm}
            className="flex-1 rounded-xl bg-teal px-4 py-2.5 text-sm font-semibold text-teal-foreground transition hover:opacity-90"
          >
            {t("cropConfirm")}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold transition hover:bg-surface-muted"
          >
            {t("cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DocumentUploader({
  kind,
  label,
  required,
  locale,
  document: doc,
  disabled,
  onUploaded,
  onRemoved,
}: {
  kind: DocumentKind;
  label: string;
  required: boolean;
  locale: "fa" | "en";
  document?: UiDocument;
  disabled?: boolean;
  onUploaded: (doc: UiDocument) => void;
  onRemoved: (id: string) => void;
}) {
  const t = useTranslations("Credit");
  const reduceMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<UploadState>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string>("");
  const [pendingCrop, setPendingCrop] = useState<{ dataUrl: string; name: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  async function upload(name: string, mime: string, dataUrl: string) {
    setState("uploading");
    setProgress(10);
    // Progress is a simulation, but it is tied to the real request: it
    // advances while the POST is in flight and completes only on response.
    const timer = setInterval(() => {
      setProgress((p) => Math.min(p + 12, 90));
    }, 120);
    try {
      const res = await fetch("/api/credit/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, name, mime, size: dataUrlByteSize(dataUrl), dataUrl }),
      });
      const data = (await res.json().catch(() => null)) as
        | { document: Omit<CreditDocument, "dataUrl">; error?: string }
        | { error: string }
        | null;
      if (!res.ok || !data || !("document" in data)) {
        throw new Error((data && "error" in data && data.error) || "upload_failed");
      }
      setProgress(100);
      setState("done");
      onUploaded({ ...data.document, dataUrl });
    } catch (e) {
      setState("error");
      setError(e instanceof Error ? e.message : "upload_failed");
    } finally {
      clearInterval(timer);
    }
  }

  async function handleFile(file: File) {
    setError("");
    setState("validating");
    const validation = validateDocument({ mime: file.type, size: file.size });
    if (!validation.ok) {
      setState("error");
      setError(validation.error);
      return;
    }
    const dataUrl = await readAsDataUrl(file);
    // The national card photo goes through the square-crop dialog first.
    if (kind === "national_card" && file.type.startsWith("image/")) {
      setState("idle");
      setPendingCrop({ dataUrl, name: file.name });
      return;
    }
    await upload(file.name, file.type, dataUrl);
  }

  async function remove() {
    if (!doc) return;
    await fetch(`/api/credit/documents/${doc.id}`, { method: "DELETE" }).catch(() => null);
    setState("idle");
    setProgress(0);
    onRemoved(doc.id);
  }

  const busy = state === "validating" || state === "uploading";

  return (
    <div
      className={`rounded-2xl border border-dashed p-4 transition ${
        dragOver ? "border-teal bg-surface-muted" : "border-border bg-background"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file && !disabled) void handleFile(file);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          {label}
          {required && <span className="text-accent"> *</span>}
        </p>
        {doc && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal">
            <CheckCircle2 className="h-4 w-4" />
            {t("uploaded")}
          </span>
        )}
      </div>

      {doc ? (
        <div className="mt-3 flex items-center gap-3">
          {doc.mime.startsWith("image/") && doc.dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={doc.dataUrl} alt={doc.name} className="h-16 w-16 rounded-xl border border-border object-cover" />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-xl border border-border bg-surface-muted">
              <FileText className="h-7 w-7 text-muted" />
            </span>
          )}
          <div className="min-w-0 flex-1 text-xs text-muted">
            <p className="truncate font-semibold text-foreground">{doc.name}</p>
            <p className="mt-0.5">
              {Math.max(1, Math.round(doc.size / 1024)).toLocaleString(locale === "fa" ? "fa-IR" : "en-US")} KB
            </p>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() => void remove()}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold transition hover:bg-surface-muted"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t("remove")}
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => inputRef.current?.click()}
          className="mt-3 flex w-full flex-col items-center gap-1.5 rounded-xl px-3 py-5 text-sm text-muted transition hover:bg-surface-muted disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-7 w-7 animate-spin text-teal" /> : <UploadCloud className="h-7 w-7 text-teal" />}
          <span className="font-semibold text-foreground">{t("dropOrClick")}</span>
          <span className="text-xs">{t("docHint")}</span>
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleFile(file);
        }}
      />

      {state === "uploading" && (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
            <motion.div
              className="h-full bg-teal"
              animate={{ width: `${progress}%` }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.15 }}
            />
          </div>
          <p className="mt-1 text-xs text-muted">
            {t("uploading")} {locale === "fa" ? `${progress}٪` : `${progress}%`}
          </p>
        </div>
      )}
      {state === "error" && (
        <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
          <XCircle className="h-4 w-4" />
          {t(`docError.${DOC_ERROR_KEYS[error] ?? "upload_failed"}` as "docError.upload_failed")}
        </p>
      )}

      {pendingCrop && (
        <CropDialog
          imageUrl={pendingCrop.dataUrl}
          onCancel={() => setPendingCrop(null)}
          onConfirm={(cropped) => {
            const name = pendingCrop.name;
            setPendingCrop(null);
            void upload(name, "image/jpeg", cropped);
          }}
        />
      )}
    </div>
  );
}
