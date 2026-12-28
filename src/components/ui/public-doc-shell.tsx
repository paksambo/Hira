import Link from "next/link";
import { HiraLogo } from "@/components/ui/hira-logo";
import { PublicFooter } from "@/components/ui/public-footer";
import { SkipLink } from "@/components/ui/skip-link";
import { ThemeToggle } from "@/components/ui/theme-toggle";

interface PublicDocShellProps {
  activePath: "/help" | "/terms" | "/privacy";
  children: React.ReactNode;
}

export function PublicDocShell({ activePath, children }: PublicDocShellProps) {
  const navItems = [
    { href: "/opportunities", label: "Opportunities" },
    { href: "/help", label: "Help" },
    { href: "/terms", label: "Terms" },
    { href: "/privacy", label: "Privacy" },
  ] as const;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <header className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link
            href="/"
            aria-label="Hira home"
            className="inline-flex min-h-11 items-center"
          >
            <HiraLogo size={26} priority />
          </Link>

          <nav
            aria-label="Primary"
            className="flex flex-wrap items-center gap-2 sm:gap-4"
          >
            {navItems.map((item) => {
              const active = item.href === activePath;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={
                    active
                      ? "inline-flex min-h-11 min-w-11 items-center justify-center px-2.5 text-sm font-semibold text-[var(--hira-ink)]"
                      : "inline-flex min-h-11 min-w-11 items-center justify-center px-2.5 text-sm font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)]"
                  }
                >
                  {item.label}
                </Link>
              );
            })}
            <ThemeToggle variant="compact" />
            <Link
              href="/auth"
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] bg-[var(--hira-cta-bg)] px-3.5 py-2 text-xs font-medium text-[var(--hira-cta-text)] hover:bg-[var(--hira-cta-hover)]"
            >
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-12"
      >
        <article className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-10">
          {children}
        </article>
      </main>

      <PublicFooter maxWidth="5xl" />
    </div>
  );
}
