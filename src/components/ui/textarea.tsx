import * as React from "react";
import { cn } from "@/lib/utils";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          "w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-input-border)] bg-[var(--hira-surface)] px-3.5 py-2.5 text-base leading-relaxed text-[var(--hira-ink)] placeholder:text-[var(--hira-ink-muted)] transition-colors duration-150 hover:border-[var(--hira-input-border-hover)] disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";
