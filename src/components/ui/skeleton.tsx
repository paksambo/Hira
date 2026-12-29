import * as React from "react";
import { cn } from "@/lib/utils";

export type SkeletonTone = "default" | "muted" | "vault" | "accent";
export type SkeletonRadius = "control" | "card" | "pill" | "full" | "sm";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: SkeletonTone;
  rounded?: SkeletonRadius;
}

const TONE_CLASSES: Record<SkeletonTone, string> = {
  default: "bg-[var(--hira-subtle)]",
  muted: "bg-[var(--hira-border)]/75",
  vault: "bg-[var(--hira-vault-surface)]",
  accent: "bg-[var(--hira-accent-border)]/45",
};

const RADIUS_CLASSES: Record<SkeletonRadius, string> = {
  sm: "rounded-[6px]",
  control: "rounded-[var(--hira-radius-control)]",
  card: "rounded-[var(--hira-radius-card)]",
  pill: "rounded-[var(--hira-radius-pill)]",
  full: "rounded-full",
};

export function Skeleton({
  className,
  tone = "default",
  rounded = "control",
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse",
        TONE_CLASSES[tone],
        RADIUS_CLASSES[rounded],
        className
      )}
      {...props}
    />
  );
}
