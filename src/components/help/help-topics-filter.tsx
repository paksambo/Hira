"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";

export interface HelpSectionItem {
  readonly id: string;
  readonly title: string;
  readonly body: readonly string[];
}

export function HelpTopicsFilter({
  sections,
}: {
  sections: readonly HelpSectionItem[];
}) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!normalized) return sections;
    return sections.filter(
      (section) =>
        section.title.toLowerCase().includes(normalized) ||
        section.body.some((p) => p.toLowerCase().includes(normalized))
    );
  }, [sections, normalized]);

  return (
    <>
      <header className="border-b border-[var(--hira-border)] pb-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--hira-ink)] sm:text-3xl">
          Help &amp; settlement guide
        </h1>
        <p className="mt-2 max-w-[58ch] text-sm leading-relaxed text-[var(--hira-ink-secondary)]">
          How wallets, fees, exact approvals, IDRX conversion, and payment-gated
          deliverables work in Hira.
        </p>

        <search className="mt-4 max-w-md">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--hira-ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search help topics"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search fees, IDRX, approvals, wallets..."
              className="min-h-11 w-full rounded-[var(--hira-radius-control)] border border-[var(--hira-input-border)] bg-[var(--hira-canvas)] py-2 pr-10 pl-10 text-base text-[var(--hira-ink)] placeholder:text-[var(--hira-ink-muted)] hover:border-[var(--hira-input-border-hover)] md:text-sm"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear help search"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-1 inline-flex min-h-11 min-w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[var(--hira-radius-control)] text-[var(--hira-ink-muted)] hover:text-[var(--hira-ink)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </search>

        <nav aria-label="Help topics" className="mt-4 flex flex-wrap gap-2">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="inline-flex min-h-11 items-center rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3 text-xs font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
            >
              {section.title.split(":")[0]}
            </a>
          ))}
        </nav>
      </header>

      <div className="mt-8 space-y-8">
        {filtered.length === 0 ? (
          <div
            role="status"
            className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-5 text-sm text-[var(--hira-ink-secondary)]"
          >
            <p>No help topics match &ldquo;{query.trim()}&rdquo;.</p>
            <button
              type="button"
              onClick={() => setQuery("")}
              className="mt-2 inline-flex min-h-11 cursor-pointer items-center font-medium text-[var(--hira-ink)] underline"
            >
              Show all topics
            </button>
          </div>
        ) : (
          filtered.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-8">
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                {section.title}
              </h2>
              <div className="mt-2.5 max-w-[58ch] space-y-2.5 text-sm leading-relaxed text-[var(--hira-ink-secondary)]">
                {section.body.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </>
  );
}
