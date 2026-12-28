"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  FileCheck2,
  ImagePlus,
  Loader2,
  Lock,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  CLOUD_DOMAIN_ALLOWLIST,
  validateCloudAllowlistUrl,
} from "@/config/allowlist";
import { cn } from "@/lib/utils";
import {
  WATERMARK_TEXT,
  computeProofOfAuthorship,
  createWatermarkedPreview,
  type WatermarkedPreviewResult,
} from "@/lib/watermark";

export interface BountySubmitDialogProps {
  readonly open: boolean;
  readonly opportunityId: string;
  readonly onClose: () => void;
  readonly getAccessToken: () => Promise<string | null>;
  readonly onSubmitted: (proofSha256: string) => Promise<void> | void;
}

export function BountySubmitDialog({
  open,
  opportunityId,
  onClose,
  getAccessToken,
  onSubmitted,
}: BountySubmitDialogProps) {
  const router = useRouter();
  const [previewMode, setPreviewMode] = useState<"upload" | "link">("upload");
  const [watermarkResult, setWatermarkResult] =
    useState<WatermarkedPreviewResult | null>(null);
  const [watermarkedLoading, setWatermarkedLoading] = useState(false);
  const [previewLinkInput, setPreviewLinkInput] = useState("");
  const [previewSummary, setPreviewSummary] = useState("");
  const [masterUrl, setMasterUrl] = useState("");
  const [masterNote, setMasterNote] = useState("");
  const [computedProofHash, setComputedProofHash] = useState<string | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submissionFieldErrors, setSubmissionFieldErrors] = useState<{
    previewLink?: string;
    masterUrl?: string;
  }>({});
  const [submittingWork, setSubmittingWork] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const submissionErrorRef = useRef<HTMLDivElement>(null);
  const previewLinkRef = useRef<HTMLInputElement>(null);
  const masterUrlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previewValue =
      previewMode === "upload"
        ? watermarkResult?.sha256 ?? ""
        : previewLinkInput.trim();
    if (!previewValue || !masterUrl.trim() || !opportunityId) {
      setComputedProofHash(null);
      return;
    }
    let cancelled = false;
    void computeProofOfAuthorship({
      opportunityId,
      previewSha256OrUrl: previewValue,
      masterUrl: masterUrl.trim(),
      timestampIso: new Date().toISOString().slice(0, 13),
    }).then((hash) => {
      if (!cancelled) setComputedProofHash(hash);
    });
    return () => {
      cancelled = true;
    };
  }, [previewMode, watermarkResult, previewLinkInput, masterUrl, opportunityId]);

  async function handlePreviewFile(file: File | undefined) {
    if (!file) return;
    setSubmissionError(null);
    setWatermarkedLoading(true);
    try {
      const result = await createWatermarkedPreview(file);
      setWatermarkResult(result);
    } catch (err) {
      setWatermarkResult(null);
      setSubmissionError(
        err instanceof Error ? err.message : "Failed to watermark preview image."
      );
    } finally {
      setWatermarkedLoading(false);
    }
  }

  async function handleSubmitBountyWork(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setSubmissionError(null);
    setSubmissionFieldErrors({});

    let previewUrl = "";
    if (previewMode === "upload") {
      if (!watermarkResult) {
        setSubmissionError(
          "Upload a preview image to apply the automatic watermark."
        );
        requestAnimationFrame(() => submissionErrorRef.current?.focus());
        return;
      }
      previewUrl = watermarkResult.dataUrl;
    } else {
      const previewCheck = validateCloudAllowlistUrl(previewLinkInput);
      if (!previewCheck.ok || !previewCheck.normalizedUrl) {
        const msg =
          "Preview URL must be HTTPS from a supported file host (e.g. figma.com, loom.com, drive.google.com).";
        setSubmissionFieldErrors({ previewLink: msg });
        setSubmissionError(msg);
        previewLinkRef.current?.focus();
        return;
      }
      previewUrl = previewCheck.normalizedUrl;
    }

    const masterCheck = validateCloudAllowlistUrl(masterUrl);
    if (!masterCheck.ok || !masterCheck.normalizedUrl) {
      const msg = `Master deliverable URL must be HTTPS from a supported file host (${CLOUD_DOMAIN_ALLOWLIST.join(", ")}).`;
      setSubmissionFieldErrors({ masterUrl: msg });
      setSubmissionError(msg);
      masterUrlRef.current?.focus();
      return;
    }

    setSubmittingWork(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.push(`/auth?returnTo=/opportunities/${opportunityId}`);
        return;
      }

      const res = await fetch(
        `/api/opportunities/${opportunityId}/submissions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            previewUrl,
            previewSummary: previewSummary.trim() || undefined,
            masterUrl: masterCheck.normalizedUrl,
            masterNote: masterNote.trim() || undefined,
          }),
        }
      );

      const json = (await res.json()) as {
        submission?: { proofSha256: string };
        error?: string;
      };
      if (!res.ok || !json.submission) {
        setSubmissionError(json.error ?? "Failed to submit work.");
        setSubmittingWork(false);
        requestAnimationFrame(() => submissionErrorRef.current?.focus());
        return;
      }

      setWatermarkResult(null);
      setPreviewLinkInput("");
      setPreviewSummary("");
      setMasterUrl("");
      setMasterNote("");
      onClose();
      await onSubmitted(json.submission.proofSha256);
    } catch {
      setSubmissionError("Network error while submitting work.");
    } finally {
      setSubmittingWork(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submittingWork) onClose();
      }}
      closedBy={submittingWork ? "none" : "any"}
      ariaLabelledBy="submit-work-title"
      className="w-[min(94vw,620px)] p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="submit-work-title" className="font-display text-xl font-bold">
            Submit work (protected preview)
          </h2>
          <p className="mt-1 text-xs text-[var(--hira-ink-secondary)]">
            Separate your public watermarked preview from your encrypted master
            deliverable.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close submit work modal"
          onClick={onClose}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {submissionError ? (
        <div
          ref={submissionErrorRef}
          tabIndex={-1}
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] p-3 text-xs text-[var(--hira-status-error-fg)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{submissionError}</span>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmitBountyWork}
        noValidate
        className="mt-5 space-y-5"
      >
        <section className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--hira-ink)]">
              1. Public preview (auto-watermarked)
            </h3>
            <div className="inline-flex gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-1">
              <button
                type="button"
                aria-pressed={previewMode === "upload"}
                onClick={() => setPreviewMode("upload")}
                className={cn(
                  "inline-flex min-h-11 cursor-pointer items-center rounded-[6px] px-3 py-2 text-xs font-medium transition-colors",
                  previewMode === "upload"
                    ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                    : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                )}
              >
                Upload image
              </button>
              <button
                type="button"
                aria-pressed={previewMode === "link"}
                onClick={() => setPreviewMode("link")}
                className={cn(
                  "inline-flex min-h-11 cursor-pointer items-center rounded-[6px] px-3 py-2 text-xs font-medium transition-colors",
                  previewMode === "link"
                    ? "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)]"
                    : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                )}
              >
                View-only URL
              </button>
            </div>
          </div>

          {previewMode === "upload" ? (
            <div className="mt-3">
              <label
                htmlFor="bounty-preview-file"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  void handlePreviewFile(file);
                }}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center rounded-[var(--hira-radius-control)] border border-dashed p-5 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--hira-accent-text)]",
                  dragActive
                    ? "border-[var(--hira-accent)] bg-[var(--hira-accent-soft)]"
                    : "border-[var(--hira-input-border)] bg-[var(--hira-surface)] hover:border-[var(--hira-input-border-hover)]"
                )}
              >
                <ImagePlus
                  className="h-6 w-6 text-[var(--hira-ink-muted)]"
                  aria-hidden="true"
                />
                <span className="mt-2 text-xs font-medium text-[var(--hira-ink)]">
                  Drop PNG, JPG, or WebP here, or click to browse
                </span>
                <span className="mt-1 text-xs text-[var(--hira-ink-muted)]">
                  Automatically stamped with &ldquo;{WATERMARK_TEXT}&rdquo; in
                  your browser
                </span>
                <input
                  id="bounty-preview-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="visually-hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    void handlePreviewFile(file);
                  }}
                />
              </label>

              {watermarkedLoading ? (
                <div className="mt-3 flex items-center gap-2 text-xs text-[var(--hira-ink-secondary)]">
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Applying diagonal canvas watermark...</span>
                </div>
              ) : null}

              {watermarkResult ? (
                <div className="mt-3 rounded-[8px] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={watermarkResult.dataUrl}
                    alt="Auto-watermarked preview"
                    width={watermarkResult.width}
                    height={watermarkResult.height}
                    className="h-auto max-h-48 w-full rounded-[6px] object-contain"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--hira-ink-secondary)]">
                    <span className="tabular-money">
                      {watermarkResult.width}x{watermarkResult.height} ·{" "}
                      {Math.round(watermarkResult.sizeBytes / 1024)} KB ·{" "}
                      {watermarkResult.durationMs}ms
                    </span>
                    <span className="tabular-money text-[var(--hira-accent-text)]">
                      SHA-256: {watermarkResult.sha256.slice(0, 12)}...
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-3">
              <label
                htmlFor="bounty-preview-url"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Supported preview URL (Figma, Loom, Vimeo, Google Drive)
              </label>
              <Input
                ref={previewLinkRef}
                id="bounty-preview-url"
                type="url"
                value={previewLinkInput}
                aria-invalid={
                  submissionFieldErrors.previewLink ? "true" : "false"
                }
                aria-describedby={
                  submissionFieldErrors.previewLink
                    ? "bounty-preview-url-error"
                    : undefined
                }
                onChange={(e) => {
                  setPreviewLinkInput(e.target.value);
                  if (submissionFieldErrors.previewLink) {
                    setSubmissionFieldErrors((prev) => ({
                      ...prev,
                      previewLink: undefined,
                    }));
                  }
                }}
                placeholder="https://www.figma.com/file/..."
                className="mt-1.5"
              />
              {submissionFieldErrors.previewLink ? (
                <p
                  id="bounty-preview-url-error"
                  className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
                >
                  {submissionFieldErrors.previewLink}
                </p>
              ) : null}
            </div>
          )}

          <div className="mt-3">
            <label
              htmlFor="bounty-preview-summary"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Summary note{" "}
              <span className="font-normal text-[var(--hira-ink-muted)]">
                (optional)
              </span>
            </label>
            <Input
              id="bounty-preview-summary"
              value={previewSummary}
              onChange={(e) => setPreviewSummary(e.target.value)}
              placeholder="Brief walkthrough of what is included in this submission"
              className="mt-1.5"
            />
          </div>
        </section>

        <section className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--hira-ink)]">
            <Lock className="h-4 w-4 text-[var(--hira-ink)]" aria-hidden="true" />
            2. Locked master deliverable (encrypted until paid)
          </h3>
          <p className="mt-1 text-xs text-[var(--hira-ink-muted)]">
            Supported file hosts: {CLOUD_DOMAIN_ALLOWLIST.join(", ")}
          </p>

          <div className="mt-3">
            <label
              htmlFor="bounty-master-url"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Master link (HTTPS)
            </label>
            <Input
              ref={masterUrlRef}
              id="bounty-master-url"
              type="url"
              required
              value={masterUrl}
              aria-invalid={submissionFieldErrors.masterUrl ? "true" : "false"}
              aria-describedby={
                submissionFieldErrors.masterUrl
                  ? "bounty-master-url-error"
                  : undefined
              }
              onChange={(e) => {
                setMasterUrl(e.target.value);
                if (submissionFieldErrors.masterUrl) {
                  setSubmissionFieldErrors((prev) => ({
                    ...prev,
                    masterUrl: undefined,
                  }));
                }
              }}
              placeholder="https://github.com/org/repo or https://drive.google.com/..."
              className="mt-1.5"
            />
            {submissionFieldErrors.masterUrl ? (
              <p
                id="bounty-master-url-error"
                className="mt-1.5 text-xs text-[var(--hira-status-error-fg)]"
              >
                {submissionFieldErrors.masterUrl}
              </p>
            ) : null}
          </div>

          <div className="mt-3">
            <label
              htmlFor="bounty-master-note"
              className="block text-xs font-medium text-[var(--hira-ink)]"
            >
              Access password or handover instructions{" "}
              <span className="font-normal text-[var(--hira-ink-muted)]">
                (optional)
              </span>
            </label>
            <Input
              id="bounty-master-note"
              value={masterNote}
              onChange={(e) => setMasterNote(e.target.value)}
              placeholder="Archive password or release branch notes"
              className="mt-1.5"
            />
          </div>

          {computedProofHash ? (
            <div className="mt-3 flex items-center gap-2 rounded-[6px] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-3 py-2 text-xs text-[var(--hira-status-paid-fg)]">
              <FileCheck2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="tabular-money truncate">
                Timestamped authorship proof (SHA-256): {computedProofHash}
              </span>
            </div>
          ) : null}
        </section>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--hira-border)] pt-4">
          <Button variant="outline" onClick={onClose} disabled={submittingWork}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submittingWork}>
            {submittingWork ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Encrypting &amp; submitting...
              </>
            ) : (
              "Submit protected work"
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
