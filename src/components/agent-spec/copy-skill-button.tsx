"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CopySkillButton() {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");

  async function handleCopy() {
    try {
      const res = await fetch("/skill.md", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load SKILL.md");
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setStatus("copied");
      window.setTimeout(() => setStatus("idle"), 2000);
    } catch {
      setStatus("error");
      window.setTimeout(() => setStatus("idle"), 2500);
    }
  }

  return (
    <div className="inline-flex items-center">
      <Button
        type="button"
        variant="outline"
        size="default"
        onClick={() => void handleCopy()}
      >
        {status === "copied" ? (
          <>
            <Check
              className="h-4 w-4 text-[var(--hira-accent)]"
              aria-hidden="true"
            />
            Copied SKILL.md
          </>
        ) : (
          <>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy SKILL.md
          </>
        )}
      </Button>
      <span className="sr-only" role="status" aria-live="polite">
        {status === "copied"
          ? "SKILL.md copied to clipboard."
          : status === "error"
            ? "Unable to copy SKILL.md to clipboard."
            : ""}
      </span>
    </div>
  );
}
