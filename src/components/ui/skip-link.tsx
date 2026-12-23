import { cn } from "@/lib/utils";

export function SkipLink({
  href = "#main-content",
  label = "Skip to main content",
  className,
}: {
  href?: string;
  label?: string;
  className?: string;
}) {
  return (
    <a
      href={href}
      className={cn(
        "visually-hidden focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-[var(--hira-radius-control)] focus:bg-[var(--hira-cta-bg)] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-[var(--hira-cta-text)] focus:shadow-lg",
        className
      )}
    >
      {label}
    </a>
  );
}
