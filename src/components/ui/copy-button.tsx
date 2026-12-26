"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CopyButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  value?: string;
  getValue?: () => string | Promise<string>;
  label?: React.ReactNode;
  copiedLabel?: React.ReactNode;
  copiedAnnouncement?: string;
  icon?: "default" | "none";
  iconPosition?: "left" | "right";
  iconClassName?: string;
  copiedIconClassName?: string;
  variant?: "primary" | "outline" | "ghost" | "emerald" | "unstyled";
  size?: "default" | "sm" | "lg";
  resetMs?: number;
  onCopiedChange?: (copied: boolean) => void;
  onCopyError?: (message: string) => void;
}

const VARIANT_CLASSES: Record<NonNullable<CopyButtonProps["variant"]>, string> =
  {
    primary:
      "bg-[var(--hira-cta-bg)] text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]",
    outline:
      "border border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink)] hover:border-[var(--hira-border-hover)] hover:bg-[var(--hira-subtle)]",
    ghost:
      "text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]",
    emerald:
      "bg-[var(--hira-accent-bg)] text-[var(--hira-accent-fg)] hover:bg-[var(--hira-accent-hover)]",
    unstyled: "",
  };

const SIZE_CLASSES: Record<NonNullable<CopyButtonProps["size"]>, string> = {
  default: "min-h-11 px-4 py-2.5 text-sm",
  sm: "min-h-11 px-3 py-2 text-xs",
  lg: "min-h-12 px-6 py-3 text-base",
};

export function CopyButton({
  value,
  getValue,
  label = "Copy",
  copiedLabel = "Copied",
  copiedAnnouncement = "Copied to clipboard.",
  icon = "default",
  iconPosition = "left",
  iconClassName,
  copiedIconClassName,
  variant = "outline",
  size = "sm",
  resetMs = 1800,
  onCopiedChange,
  onCopyError,
  className,
  disabled,
  children,
  ...props
}: CopyButtonProps) {
  const [copied, setCopied] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState("");
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    try {
      const text = getValue ? await getValue() : (value ?? "");
      if (!text) return;
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setAnnouncement(copiedAnnouncement);
      onCopiedChange?.(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      if (resetMs > 0) {
        timerRef.current = window.setTimeout(() => {
          setCopied(false);
          setAnnouncement("");
          onCopiedChange?.(false);
        }, resetMs);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Clipboard access was blocked by the browser.";
      setAnnouncement("Could not copy to clipboard.");
      onCopyError?.(message);
    }
  }

  const iconEl =
    icon === "default" ? (
      copied ? (
        <Check
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            variant === "emerald"
              ? "text-current"
              : "text-[var(--hira-accent)]",
            copiedIconClassName
          )}
          aria-hidden="true"
        />
      ) : (
        <Copy
          className={cn("h-3.5 w-3.5 shrink-0", iconClassName)}
          aria-hidden="true"
        />
      )
    ) : null;

  const content = children ?? (copied ? copiedLabel : label);

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void handleCopy()}
        className={cn(
          variant === "unstyled"
            ? "inline-flex min-h-11 items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            : "inline-flex items-center justify-center gap-2 rounded-[var(--hira-radius-control)] font-medium transition-[background-color,border-color,color,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] active:scale-[0.985] cursor-pointer disabled:pointer-events-none disabled:opacity-50",
          variant !== "unstyled" && VARIANT_CLASSES[variant],
          variant !== "unstyled" && SIZE_CLASSES[size],
          className
        )}
        {...props}
      >
        {iconPosition === "left" ? iconEl : null}
        {content}
        {iconPosition === "right" ? iconEl : null}
      </button>
      <span
        className="visually-hidden"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </span>
    </>
  );
}
