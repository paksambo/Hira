import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import type { StatusTone } from "@/lib/status";
import { cn } from "@/lib/utils";

const statusBadgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[var(--hira-radius-pill)] border px-2.5 py-0.5 text-xs font-medium",
  {
    variants: {
      tone: {
        paid: "border-[var(--hira-status-paid-border)] bg-[var(--hira-status-paid-bg)] text-[var(--hira-status-paid-fg)]",
        pending:
          "border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] text-[var(--hira-status-pending-fg)]",
        error:
          "border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] text-[var(--hira-status-error-fg)]",
        locked:
          "border-[var(--hira-status-locked-border)] bg-[var(--hira-status-locked-bg)] text-[var(--hira-status-locked-fg)]",
        neutral:
          "border-[var(--hira-border)] bg-[var(--hira-canvas)] text-[var(--hira-ink-secondary)]",
      } satisfies Record<StatusTone, string>,
    },
    defaultVariants: {
      tone: "neutral",
    },
  }
);

export interface StatusBadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof statusBadgeVariants> {}

export function StatusBadge({
  className,
  tone,
  ...props
}: StatusBadgeProps) {
  return (
    <span
      className={cn(statusBadgeVariants({ tone }), className)}
      {...props}
    />
  );
}
