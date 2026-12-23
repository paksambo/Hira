"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export function ThemeToggle({
  variant = "compact",
  className,
}: {
  variant?: "compact" | "segmented";
  className?: string;
}) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (variant === "segmented") {
    const activeTheme = mounted ? (theme ?? "system") : "system";
    return (
      <div
        role="group"
        aria-label="Color theme"
        className={cn(
          "inline-grid grid-cols-3 gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-subtle)] p-1",
          className
        )}
      >
        {THEME_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = activeTheme === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => setTheme(opt.value)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "bg-[var(--hira-surface)] text-[var(--hira-ink)] shadow-xs font-semibold"
                  : "text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const isDark = mounted && resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-1.5 text-xs font-medium text-[var(--hira-ink-secondary)] transition-colors hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]",
        className
      )}
    >
      {mounted ? (
        isDark ? (
          <>
            <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Light mode</span>
          </>
        ) : (
          <>
            <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Dark mode</span>
          </>
        )
      ) : (
        <>
          <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Theme</span>
        </>
      )}
    </button>
  );
}
