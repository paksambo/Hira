import { HiraLogo } from "@/components/ui/hira-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { SkipLink } from "@/components/ui/skip-link";
import { cn } from "@/lib/utils";

function PublicHeaderSkeleton({
  maxWidth = "6xl",
  showSignIn = true,
  navCount = 1,
}: {
  maxWidth?: "5xl" | "6xl";
  showSignIn?: boolean;
  navCount?: number;
}) {
  const widthClass = maxWidth === "5xl" ? "max-w-5xl" : "max-w-6xl";
  return (
    <header
      aria-hidden="true"
      className="border-b border-[var(--hira-border)] bg-[var(--hira-surface)]"
    >
      <div
        className={cn(
          "mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4",
          widthClass
        )}
      >
        <div className="inline-flex min-h-11 items-center">
          <HiraLogo size={28} />
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          {Array.from({ length: navCount }).map((_, idx) => (
            <Skeleton key={idx} className="hidden h-9 w-24 sm:block" />
          ))}
          <Skeleton className="h-11 w-11" />
          {showSignIn ? <Skeleton className="h-11 w-20" /> : null}
        </div>
      </div>
    </header>
  );
}

function PublicFooterSkeleton({
  maxWidth = "6xl",
}: {
  maxWidth?: "5xl" | "6xl";
}) {
  const widthClass = maxWidth === "5xl" ? "max-w-5xl" : "max-w-6xl";
  return (
    <footer
      aria-hidden="true"
      className="border-t border-[var(--hira-border)] bg-[var(--hira-surface)]"
    >
      <div
        className={cn(
          "mx-auto flex flex-col gap-3 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6",
          widthClass
        )}
      >
        <div className="flex items-center gap-3">
          <HiraLogo size={22} />
          <Skeleton className="h-3.5 w-60 max-w-full" rounded="sm" />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Skeleton className="h-3.5 w-20" rounded="sm" />
          <Skeleton className="h-3.5 w-12" rounded="sm" />
          <Skeleton className="h-3.5 w-14" rounded="sm" />
          <Skeleton className="h-3.5 w-16" rounded="sm" />
        </div>
      </div>
    </footer>
  );
}

/**
 * 1. Landing Page (`/`) Skeleton
 */
export function HomeSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Hira home page"
      className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]"
    >
      <span className="visually-hidden">Loading Hira...</span>
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="6xl" navCount={1} showSignIn />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-12 sm:px-6 sm:py-16 lg:py-20"
      >
        <div className="grid w-full gap-10 lg:grid-cols-12 lg:items-center lg:gap-12">
          <section className="space-y-5 lg:col-span-7">
            <div className="space-y-3">
              <Skeleton className="h-10 w-full sm:h-12" rounded="sm" />
              <Skeleton className="h-10 w-11/12 sm:h-12" rounded="sm" />
              <Skeleton className="h-10 w-3/4 sm:h-12" rounded="sm" />
            </div>

            <div className="max-w-[58ch] space-y-2 pt-1">
              <Skeleton className="h-5 w-full" rounded="sm" />
              <Skeleton className="h-5 w-5/6" rounded="sm" />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-3">
              <Skeleton className="h-12 w-40" />
              <Skeleton className="h-12 w-44" />
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 border-t border-[var(--hira-border)] pt-6 sm:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="space-y-2">
                  <Skeleton className="h-3.5 w-24" rounded="sm" />
                  <Skeleton className="h-4 w-36" rounded="sm" />
                  <Skeleton className="h-3 w-40 max-w-full" rounded="sm" />
                </div>
              ))}
            </div>
          </section>

          <aside className="hira-vault rounded-[var(--hira-radius-card)] border p-6 sm:p-7 lg:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--hira-vault-border)] pb-4">
              <div className="flex items-center gap-2.5">
                <Skeleton tone="vault" className="h-8 w-8" />
                <div className="space-y-1.5">
                  <Skeleton tone="vault" className="h-4 w-36" rounded="sm" />
                  <Skeleton tone="vault" className="h-3 w-40" rounded="sm" />
                </div>
              </div>
              <Skeleton tone="vault" className="h-4 w-16" rounded="sm" />
            </div>

            <div className="mt-4 space-y-3">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] p-3.5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <Skeleton tone="vault" className="h-3 w-24 bg-[var(--hira-vault-border)]/70" rounded="sm" />
                      <Skeleton tone="vault" className="h-4 w-44 bg-[var(--hira-vault-border)]/70" rounded="sm" />
                    </div>
                    <div className="space-y-1.5 text-right">
                      <Skeleton tone="vault" className="ml-auto h-4 w-20 bg-[var(--hira-vault-border)]/70" rounded="sm" />
                      <Skeleton tone="vault" className="ml-auto h-3 w-14 bg-[var(--hira-vault-border)]/70" rounded="sm" />
                    </div>
                  </div>
                  <div className="border-t border-[var(--hira-vault-border)] pt-2.5">
                    <Skeleton tone="vault" className="h-3 w-48 bg-[var(--hira-vault-border)]/70" rounded="sm" />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-3 border-t border-[var(--hira-vault-border)] pt-4">
              <Skeleton tone="vault" className="h-4 w-60 max-w-full" rounded="sm" />
              <div className="flex flex-wrap gap-1.5">
                {[0, 1, 2, 3].map((idx) => (
                  <Skeleton
                    key={idx}
                    tone="vault"
                    className="h-6 w-16"
                    rounded="pill"
                  />
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>

      <PublicFooterSkeleton maxWidth="6xl" />
    </div>
  );
}

/**
 * 2. Auth Page (`/auth`) Skeleton
 */
export function AuthCardSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading sign-in options"
    >
      <span className="visually-hidden">Loading sign-in...</span>
      <div className="flex items-center gap-3">
        <Skeleton className="h-7 w-7 shrink-0" rounded="sm" />
        <Skeleton className="h-7 w-40" rounded="sm" />
      </div>
      <Skeleton className="mt-3 h-4 w-full" rounded="sm" />
      <Skeleton className="mt-1.5 h-4 w-4/5" rounded="sm" />

      <div className="mt-6 space-y-3">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-3.5 w-full" rounded="sm" />
        <Skeleton className="h-3.5 w-3/4" rounded="sm" />
        <Skeleton className="h-12 w-full" />
      </div>

      <div className="mt-6 space-y-2 border-t border-[var(--hira-border)] pt-5">
        <Skeleton className="h-3.5 w-full" rounded="sm" />
        <Skeleton className="h-3.5 w-5/6" rounded="sm" />
        <Skeleton className="h-3.5 w-3/4" rounded="sm" />
      </div>
    </div>
  );
}

export function AuthSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="6xl" navCount={1} showSignIn={false} />
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col items-center justify-center px-4 py-12"
      >
        <div className="hira-card w-full max-w-[440px] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
          <AuthCardSkeleton />
        </div>
      </main>
      <PublicFooterSkeleton maxWidth="6xl" />
    </div>
  );
}

/**
 * 3. Onboarding Page (`/onboarding`) Skeleton
 */
export function OnboardingFormSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading workspace setup"
      className="space-y-5"
    >
      <span className="visually-hidden">Preparing your workspace...</span>
      <div className="space-y-2">
        <Skeleton className="h-7 w-64 max-w-full" rounded="sm" />
        <Skeleton className="h-4 w-full" rounded="sm" />
        <Skeleton className="h-4 w-4/5" rounded="sm" />
      </div>

      <div className="space-y-2.5 pt-1">
        <Skeleton className="h-4 w-48" rounded="sm" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>

      <div className="space-y-1.5">
        <Skeleton className="h-4 w-28" rounded="sm" />
        <Skeleton className="h-11 w-full" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24" rounded="sm" />
          <Skeleton className="h-11 w-full" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-28" rounded="sm" />
          <Skeleton className="h-11 w-full" />
        </div>
      </div>

      <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-3">
        <Skeleton tone="muted" className="h-3.5 w-36" rounded="sm" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Skeleton tone="muted" className="h-11 w-full" />
          <Skeleton tone="muted" className="h-11 w-full" />
        </div>
      </div>

      <Skeleton className="h-12 w-full" />
    </div>
  );
}

export function OnboardingSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="6xl" navCount={0} showSignIn={false} />
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col items-center justify-center px-4 py-12"
      >
        <div className="hira-card w-full max-w-[520px] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
          <OnboardingFormSkeleton />
        </div>
      </main>
      <PublicFooterSkeleton maxWidth="6xl" />
    </div>
  );
}

/**
 * 4. Opportunities Feed (`/opportunities`) Skeleton
 */
export function OpportunitiesCardsSkeleton() {
  const spans = [
    "md:col-span-6 lg:col-span-6",
    "md:col-span-6 lg:col-span-6",
    "md:col-span-6 lg:col-span-4",
    "md:col-span-6 lg:col-span-4",
    "md:col-span-6 lg:col-span-4",
    "md:col-span-6 lg:col-span-6",
  ] as const;

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading opportunities"
      className="grid grid-cols-12 gap-4"
    >
      <span className="visually-hidden">Loading opportunities...</span>
      {spans.map((spanClass, idx) => (
        <div
          key={idx}
          className={cn(
            "hira-card col-span-12 flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5",
            spanClass
          )}
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Skeleton className="h-5 w-18" rounded="pill" />
                {idx % 2 === 0 ? (
                  <Skeleton className="h-5 w-24" rounded="pill" />
                ) : null}
              </div>
              <Skeleton className="h-3.5 w-24" rounded="sm" />
            </div>

            <Skeleton className="mt-3.5 h-3.5 w-28" rounded="sm" />
            <Skeleton className="mt-1.5 h-5 w-5/6" rounded="sm" />
            <div className="mt-2.5 space-y-1.5">
              <Skeleton className="h-3.5 w-full" rounded="sm" />
              <Skeleton className="h-3.5 w-4/5" rounded="sm" />
            </div>

            <div className="mt-3.5 flex flex-wrap gap-1.5">
              <Skeleton className="h-5 w-16" rounded="sm" />
              <Skeleton className="h-5 w-20" rounded="sm" />
              <Skeleton className="h-5 w-14" rounded="sm" />
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-3.5">
            <Skeleton className="h-5 w-24" rounded="sm" />
            <Skeleton className="h-10 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function OpportunitiesFeedSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="6xl" navCount={3} showSignIn />

      <main id="main-content" tabIndex={-1} className="flex-1">
        <section className="mx-auto max-w-6xl px-4 pt-6 pb-4 sm:px-6 sm:pt-8 sm:pb-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-9 w-64 sm:h-10" rounded="sm" />
              <Skeleton className="h-4 w-[520px] max-w-full" rounded="sm" />
            </div>
            <Skeleton className="h-4 w-28" rounded="sm" />
          </div>
        </section>

        <div className="border-y border-[var(--hira-border)] bg-[var(--hira-surface)]/95">
          <div className="mx-auto flex max-w-6xl flex-col gap-2.5 px-4 py-2.5 sm:px-6 md:flex-row md:items-center">
            <Skeleton className="h-11 flex-1" />
            <div className="hidden gap-2 md:flex">
              <Skeleton className="h-11 w-36" />
              <Skeleton className="h-11 w-36" />
              <Skeleton className="h-11 w-36" />
            </div>
          </div>
        </div>

        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          <OpportunitiesCardsSkeleton />
        </div>
      </main>

      <PublicFooterSkeleton maxWidth="6xl" />
    </div>
  );
}

/**
 * 5. Post Opportunity (`/opportunities/new`) Skeleton
 */
export function NewOpportunityFormSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading opportunity form"
      className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8 space-y-5"
    >
      <span className="visually-hidden">Loading opportunity form...</span>

      <div className="space-y-2">
        <Skeleton className="h-8 w-56" rounded="sm" />
        <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
      </div>

      <div className="space-y-2">
        <Skeleton className="h-4 w-36" rounded="sm" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-20" rounded="sm" />
          <Skeleton className="h-12 w-full" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-36" rounded="sm" />
          <Skeleton className="h-11 w-full" />
        </div>
      </div>

      <div className="space-y-1.5">
        <Skeleton className="h-4 w-32" rounded="sm" />
        <Skeleton className="h-11 w-full" />
      </div>

      <div className="space-y-1.5">
        <Skeleton className="h-4 w-48" rounded="sm" />
        <Skeleton className="h-28 w-full" />
      </div>

      <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-3">
        <Skeleton tone="muted" className="h-3.5 w-40" rounded="sm" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Skeleton tone="muted" className="h-11 w-full" />
          <Skeleton tone="muted" className="h-12 w-full" />
          <Skeleton tone="muted" className="h-12 w-full" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hira-border)] pt-5">
        <Skeleton className="h-4 w-64 max-w-full" rounded="sm" />
        <Skeleton className="h-12 w-44" />
      </div>
    </div>
  );
}

export function NewOpportunitySkeleton() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="6xl" navCount={3} showSignIn={false} />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10"
      >
        <div className="mb-4">
          <Skeleton className="h-6 w-36" rounded="sm" />
        </div>
        <NewOpportunityFormSkeleton />
      </main>
      <PublicFooterSkeleton maxWidth="6xl" />
    </div>
  );
}

/**
 * 6. Opportunity Detail (`/opportunities/[id]`) Skeleton
 */
export function OpportunityDetailContentSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading opportunity details"
      className="space-y-6"
    >
      <span className="visually-hidden">Loading opportunity details...</span>

      <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-6 w-20" rounded="pill" />
            <Skeleton className="h-6 w-18" rounded="pill" />
            <Skeleton className="h-4 w-28" rounded="sm" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-6 w-28" rounded="pill" />
            <Skeleton className="h-6 w-24" rounded="pill" />
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-36" rounded="sm" />
            <Skeleton className="h-8 w-80 max-w-full sm:h-9" rounded="sm" />
          </div>
          <div className="space-y-1.5 sm:text-right">
            <Skeleton className="h-3.5 w-24 sm:ml-auto" rounded="sm" />
            <Skeleton className="h-8 w-36 sm:ml-auto" rounded="sm" />
            <Skeleton className="h-3.5 w-28 sm:ml-auto" rounded="sm" />
          </div>
        </div>

        <div className="mt-6 max-w-[75ch] space-y-2.5">
          <Skeleton className="h-4 w-full" rounded="sm" />
          <Skeleton className="h-4 w-full" rounded="sm" />
          <Skeleton className="h-4 w-5/6" rounded="sm" />
          <Skeleton className="h-4 w-2/3" rounded="sm" />
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <Skeleton className="h-6 w-20" rounded="sm" />
          <Skeleton className="h-6 w-24" rounded="sm" />
          <Skeleton className="h-6 w-16" rounded="sm" />
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--hira-border)] pt-5">
          <Skeleton className="h-12 w-52" />
          <Skeleton className="h-4 w-24" rounded="sm" />
        </div>
      </section>

      <section className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-8">
        <div className="space-y-2">
          <Skeleton className="h-6 w-48" rounded="sm" />
          <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="space-y-1.5">
                  <Skeleton tone="muted" className="h-4 w-32" rounded="sm" />
                  <Skeleton tone="muted" className="h-3 w-24" rounded="sm" />
                </div>
                <Skeleton tone="muted" className="h-5 w-20" rounded="pill" />
              </div>
              <Skeleton tone="muted" className="h-32 w-full" />
              <div className="flex items-center justify-between border-t border-[var(--hira-border)] pt-3">
                <Skeleton tone="muted" className="h-3.5 w-36" rounded="sm" />
                <Skeleton tone="muted" className="h-9 w-28" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function OpportunityDetailSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="6xl" navCount={3} showSignIn />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6"
      >
        <div className="mb-4">
          <Skeleton className="h-6 w-32" rounded="sm" />
        </div>
        <OpportunityDetailContentSkeleton />
      </main>
      <PublicFooterSkeleton maxWidth="6xl" />
    </div>
  );
}

/**
 * 7. Hosted Checkout (`/pay/[slug]`) Skeleton
 */
export function PayCheckoutContentSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading payment details"
    >
      <span className="visually-hidden">Loading payment details...</span>

      {/* Invoice header */}
      <div className="flex flex-col gap-3 border-b border-[var(--hira-border)] pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-28" rounded="pill" />
            <Skeleton className="h-4 w-16" rounded="sm" />
          </div>
          <Skeleton className="h-7 w-56 max-w-full" rounded="sm" />
          <Skeleton className="h-4 w-64 max-w-full" rounded="sm" />
        </div>
        <div className="space-y-1.5 sm:text-right">
          <Skeleton className="h-3.5 w-16 sm:ml-auto" rounded="sm" />
          <Skeleton className="h-7 w-32 sm:ml-auto" rounded="sm" />
          <Skeleton className="h-3.5 w-20 sm:ml-auto" rounded="sm" />
        </div>
      </div>

      {/* Recipient metadata strip */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--hira-radius-control)] bg-[var(--hira-canvas)] px-3.5 py-2.5">
        <div className="flex items-center gap-3">
          <Skeleton tone="muted" className="h-4 w-36" rounded="sm" />
          <Skeleton tone="muted" className="h-4 w-28" rounded="sm" />
        </div>
        <Skeleton tone="muted" className="h-9 w-28" />
      </div>

      {/* Milestones */}
      <div className="mt-5 space-y-2.5">
        <div className="flex items-center justify-between">
          <Skeleton className="h-3.5 w-32" rounded="sm" />
          <Skeleton className="h-3.5 w-20" rounded="sm" />
        </div>
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-3 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3.5"
          >
            <div className="space-y-1.5">
              <Skeleton tone="muted" className="h-4 w-44" rounded="sm" />
              <Skeleton tone="muted" className="h-3 w-32" rounded="sm" />
            </div>
            <Skeleton tone="muted" className="h-5 w-24" rounded="sm" />
          </div>
        ))}
      </div>

      {/* Payment execution panel */}
      <div className="mt-6 space-y-4 border-t border-[var(--hira-border)] pt-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-24" rounded="sm" />
            <Skeleton className="h-11 w-full" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-20" rounded="sm" />
            <Skeleton className="h-11 w-full" />
          </div>
        </div>

        <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-4 space-y-2.5">
          <div className="flex justify-between">
            <Skeleton tone="muted" className="h-3.5 w-24" rounded="sm" />
            <Skeleton tone="muted" className="h-4 w-28" rounded="sm" />
          </div>
          <div className="flex justify-between">
            <Skeleton tone="muted" className="h-3.5 w-28" rounded="sm" />
            <Skeleton tone="muted" className="h-3.5 w-20" rounded="sm" />
          </div>
          <Skeleton tone="muted" className="h-1.5 w-full" rounded="pill" />
        </div>

        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  );
}

export function PayCheckoutSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]">
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="6xl" navCount={0} showSignIn />
      <div className="mx-auto w-full max-w-[600px] flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <main
          id="main-content"
          tabIndex={-1}
          className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-7"
        >
          <PayCheckoutContentSkeleton />
        </main>
        <Skeleton className="mx-auto mt-4 h-3.5 w-80 max-w-full" rounded="sm" />
      </div>
      <PublicFooterSkeleton maxWidth="6xl" />
    </div>
  );
}

/**
 * 8. AI Agent Spec (`/agent-spec`) Skeleton
 */
export function AgentSpecSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading AI agent specification"
      className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]"
    >
      <span className="visually-hidden">Loading AI agent specification...</span>
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="5xl" navCount={1} showSignIn />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-10 sm:px-6 sm:py-12"
      >
        <section className="space-y-4">
          <Skeleton className="h-10 w-72 max-w-full" rounded="sm" />
          <div className="max-w-[68ch] space-y-2">
            <Skeleton className="h-4 w-full" rounded="sm" />
            <Skeleton className="h-4 w-11/12" rounded="sm" />
            <Skeleton className="h-4 w-3/4" rounded="sm" />
          </div>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <Skeleton className="h-11 w-36" />
            <Skeleton className="h-11 w-36" />
            <Skeleton className="h-11 w-40" />
          </div>
        </section>

        {/* Operating boundary vault card */}
        <section className="hira-vault rounded-[var(--hira-radius-card)] border p-6 sm:p-7 space-y-4">
          <Skeleton tone="vault" className="h-6 w-80 max-w-full" rounded="sm" />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="rounded-[var(--hira-radius-control)] border border-[var(--hira-vault-border)] bg-[var(--hira-vault-surface)] p-4 space-y-2.5"
              >
                <Skeleton tone="vault" className="h-4 w-32 bg-[var(--hira-vault-border)]/70" rounded="sm" />
                <Skeleton tone="vault" className="h-3.5 w-full bg-[var(--hira-vault-border)]/70" rounded="sm" />
                <Skeleton tone="vault" className="h-3.5 w-5/6 bg-[var(--hira-vault-border)]/70" rounded="sm" />
                <Skeleton tone="vault" className="h-3.5 w-4/5 bg-[var(--hira-vault-border)]/70" rounded="sm" />
              </div>
            ))}
          </div>
          <Skeleton tone="vault" className="h-14 w-full" />
        </section>

        {/* Auth & scopes card */}
        <section className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 space-y-4">
          <Skeleton className="h-6 w-48" rounded="sm" />
          <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
          <Skeleton className="h-16 w-full" />
          <div className="space-y-3 pt-2">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--hira-border)] pt-3"
              >
                <Skeleton className="h-4 w-36" rounded="sm" />
                <Skeleton className="h-4 flex-1 min-w-[200px]" rounded="sm" />
              </div>
            ))}
          </div>
        </section>

        {/* Endpoint cards */}
        <section className="space-y-4">
          <Skeleton className="h-7 w-32" rounded="sm" />
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="hira-card rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-6 w-12" />
                  <Skeleton className="h-5 w-52" rounded="sm" />
                </div>
                <Skeleton className="h-6 w-36" rounded="pill" />
              </div>
              <Skeleton className="h-5 w-48" rounded="sm" />
              <Skeleton className="h-4 w-full" rounded="sm" />
              <Skeleton className="h-28 w-full" />
            </div>
          ))}
        </section>
      </main>

      <PublicFooterSkeleton maxWidth="5xl" />
    </div>
  );
}

/**
 * 9. Help Page (`/help`) Skeleton
 */
export function HelpSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading help guide"
      className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]"
    >
      <span className="visually-hidden">Loading help guide...</span>
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="5xl" navCount={4} showSignIn />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-12"
      >
        <article className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-10">
          <div className="border-b border-[var(--hira-border)] pb-6 space-y-3">
            <Skeleton className="h-8 w-64 max-w-full" rounded="sm" />
            <Skeleton className="h-4 w-96 max-w-full" rounded="sm" />
            <Skeleton className="mt-2 h-11 w-full max-w-md" />
            <div className="flex flex-wrap gap-2 pt-1">
              {[140, 110, 150, 120, 160].map((w, idx) => (
                <Skeleton
                  key={idx}
                  className="h-11"
                  style={{ width: `${w}px` }}
                />
              ))}
            </div>
          </div>

          <div className="mt-8 space-y-8">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="max-w-[58ch] space-y-2.5">
                <Skeleton className="h-6 w-72 max-w-full" rounded="sm" />
                <Skeleton className="h-4 w-full" rounded="sm" />
                <Skeleton className="h-4 w-11/12" rounded="sm" />
                <Skeleton className="h-4 w-3/4" rounded="sm" />
              </div>
            ))}
          </div>
        </article>
      </main>

      <PublicFooterSkeleton maxWidth="5xl" />
    </div>
  );
}

/**
 * 10. Legal Doc Pages (`/privacy`, `/terms`) Skeleton
 */
export function LegalDocSkeleton({ label = "document" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={`Loading ${label}`}
      className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]"
    >
      <span className="visually-hidden">Loading {label}...</span>
      <SkipLink />
      <PublicHeaderSkeleton maxWidth="5xl" navCount={4} showSignIn />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-12"
      >
        <article className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-6 sm:p-10">
          <div className="border-b border-[var(--hira-border)] pb-6 space-y-2.5">
            <Skeleton className="h-8 w-52" rounded="sm" />
            <Skeleton className="h-3.5 w-40" rounded="sm" />
          </div>

          <div className="mt-8 max-w-[58ch] space-y-7">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="space-y-2.5">
                <Skeleton className="h-6 w-64 max-w-full" rounded="sm" />
                <Skeleton className="h-4 w-full" rounded="sm" />
                <Skeleton className="h-4 w-full" rounded="sm" />
                <Skeleton className="h-4 w-5/6" rounded="sm" />
              </div>
            ))}
          </div>
        </article>
      </main>

      <PublicFooterSkeleton maxWidth="5xl" />
    </div>
  );
}

/**
 * 11. Telegram Mini App (`/tg`) Skeleton
 */
export function TelegramMiniAppSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Hira Mini App"
      className="flex min-h-dvh flex-col bg-[var(--hira-canvas)] text-[var(--hira-ink)]"
    >
      <span className="visually-hidden">Loading Hira Mini App...</span>
      <SkipLink />

      <header
        aria-hidden="true"
        className="sticky top-0 z-20 border-b border-[var(--hira-border)] bg-[var(--hira-surface)]"
      >
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <HiraLogo size={24} />
            <Skeleton className="h-6 w-18" rounded="pill" />
          </div>
          <Skeleton className="h-11 w-11" />
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-5 px-4 py-5"
      >
        <section className="hira-vault rounded-[var(--hira-radius-card)] border p-5 space-y-3">
          <Skeleton tone="vault" className="h-3.5 w-36" rounded="sm" />
          <Skeleton tone="vault" className="h-7 w-48" rounded="sm" />
          <div className="space-y-1.5">
            <Skeleton tone="vault" className="h-3.5 w-full" rounded="sm" />
            <Skeleton tone="vault" className="h-3.5 w-4/5" rounded="sm" />
          </div>
          <Skeleton tone="vault" className="mt-2 h-11 w-full" />
        </section>

        <section className="grid grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="hira-card flex flex-col justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-4"
            >
              <Skeleton className="h-9 w-9" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-24" rounded="sm" />
                <Skeleton className="h-3 w-28" rounded="sm" />
              </div>
            </div>
          ))}
        </section>

        <div className="flex min-h-12 items-center justify-between gap-3 rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-4 py-3.5">
          <Skeleton className="h-4 w-56" rounded="sm" />
          <Skeleton className="h-4 w-4" rounded="sm" />
        </div>
      </main>

      <footer aria-hidden="true" className="mx-auto w-full max-w-lg px-4 pt-2 pb-5">
        <Skeleton className="mx-auto h-3.5 w-72 max-w-full" rounded="sm" />
      </footer>
    </div>
  );
}
