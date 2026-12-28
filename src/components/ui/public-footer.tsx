import Link from "next/link";
import { HiraLogo } from "@/components/ui/hira-logo";
import { cn } from "@/lib/utils";

interface PublicFooterProps {
  maxWidth?: "4xl" | "5xl" | "6xl";
}

const MAX_WIDTH_CLASS: Record<NonNullable<PublicFooterProps["maxWidth"]>, string> = {
  "4xl": "max-w-4xl",
  "5xl": "max-w-5xl",
  "6xl": "max-w-6xl",
};

export function PublicFooter({ maxWidth = "5xl" }: PublicFooterProps) {
  return (
    <footer className="border-t border-[var(--hira-border)] bg-[var(--hira-surface)]">
      <div
        className={cn(
          "mx-auto flex flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6",
          MAX_WIDTH_CLASS[maxWidth]
        )}
      >
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <Link
            href="/"
            aria-label="Hira home"
            className="inline-flex min-h-11 items-center"
          >
            <HiraLogo size={24} />
          </Link>
          <p className="text-xs text-[var(--hira-ink-muted)]">
            Non-custodial settlement: 0% direct transfers · 0.3% swaps &amp; bridges.
          </p>
        </div>

        <nav
          aria-label="Footer"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[var(--hira-ink-secondary)]"
        >
          <Link
            href="/opportunities"
            className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 hover:text-[var(--hira-ink)] hover:underline"
          >
            Opportunities
          </Link>
          <Link
            href="/help"
            className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 hover:text-[var(--hira-ink)] hover:underline"
          >
            Help
          </Link>
          <Link
            href="/terms"
            className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 hover:text-[var(--hira-ink)] hover:underline"
          >
            Terms
          </Link>
          <Link
            href="/privacy"
            className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 hover:text-[var(--hira-ink)] hover:underline"
          >
            Privacy
          </Link>
          <Link
            href="/agent-spec"
            className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 hover:text-[var(--hira-ink)] hover:underline"
          >
            AI agent spec
          </Link>
          <Link
            href="/auth"
            className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 hover:text-[var(--hira-ink)] hover:underline"
          >
            Sign in
          </Link>
        </nav>
      </div>
    </footer>
  );
}
