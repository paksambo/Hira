import { cn } from "@/lib/utils";

export interface HiraLogoProps {
  size?: number;
  variant?: "wordmark" | "icon";
  tone?: "auto" | "dark";
  /** Retained for caller compatibility; inline SVG renders synchronously without network preload. */
  priority?: boolean;
  className?: string;
}

const WORDMARK_ASPECT_RATIO = 202 / 64;

export function HiraLogo({
  size = 28,
  variant = "wordmark",
  tone = "auto",
  className,
}: HiraLogoProps) {
  const height = size;
  const width =
    variant === "wordmark" ? Math.round(size * WORDMARK_ASPECT_RATIO) : size;

  // Trim SVG viewBox left inset (~10/64) on wordmarks so the vertical stem aligns with page headings.
  const opticalOffset = variant === "wordmark" ? "-ml-1" : undefined;

  const inkFill =
    tone === "dark" ? "var(--hira-vault-fg, #FAFAFA)" : "var(--hira-ink)";
  const accentFill =
    tone === "dark"
      ? "var(--hira-promo-cta-bg, #10B981)"
      : "var(--hira-accent)";

  return (
    <span className={cn("inline-flex shrink-0 items-center", opticalOffset)}>
      {variant === "wordmark" ? (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 202 64"
          width={width}
          height={height}
          role="img"
          aria-label="Hira"
          className={cn("block shrink-0", className)}
        >
          <g>
            <rect
              x="10"
              y="10"
              width="10.5"
              height="44"
              rx="2.5"
              fill={inkFill}
            />
            <path
              d="M20.5 34 C20.5 26 26 23.5 32 23.5 C39.5 23.5 44 28.5 44 36 V51.5 C44 52.88 42.88 54 41.5 54 H36 C34.62 54 33.5 52.88 33.5 51.5 V36.5 C33.5 33.2 31.6 31.5 28.8 31.5 C24.5 31.5 20.5 34.5 20.5 39 Z"
              fill={inkFill}
            />
            <circle cx="38.75" cy="15.5" r="5.5" fill={accentFill} />
          </g>
          <g transform="translate(50, 1)">
            <rect
              x="14"
              y="10"
              width="8.5"
              height="42"
              rx="2"
              fill={inkFill}
            />
            <path
              d="M22.5 31.5 C24 26 28.5 23.5 33.5 23.5 C40 23.5 44 27.8 44 34.5 V50 C44 51.1 43.1 52 42 52 H37.5 C36.4 52 35.5 51.1 35.5 50 V35.5 C35.5 32 33.5 30.2 30.5 30.2 C26.8 30.2 22.5 33 22.5 37.5 Z"
              fill={inkFill}
            />
            <rect
              x="54.75"
              y="11"
              width="8.5"
              height="8.5"
              rx="2.2"
              fill={inkFill}
            />
            <rect
              x="54.75"
              y="24"
              width="8.5"
              height="28"
              rx="2"
              fill={inkFill}
            />
            <rect
              x="74"
              y="24"
              width="8.5"
              height="28"
              rx="2"
              fill={inkFill}
            />
            <path
              d="M82.5 32 C84 26.5 87.8 23.8 93 23.8 H95.5 C96.6 23.8 97.5 24.7 97.5 25.8 V29.5 C97.5 30.6 96.6 31.5 95.5 31.5 H93 C87.5 31.5 82.5 34.5 82.5 39.5 Z"
              fill={inkFill}
            />
            <path
              fillRule="evenodd"
              d="M128.5 24 H135 C136.1 24 137 24.9 137 26 V50 C137 51.1 136.1 52 135 52 H129.5 C128.4 52 127.5 51.1 127.5 50 V47.8 C125 50.8 121.3 52.5 116.8 52.5 C108.5 52.5 102.5 46.5 102.5 38 C102.5 29.5 108.5 23.5 116.8 23.5 C121.3 23.5 125 25.2 127.5 28.2 V26 C127.5 24.9 128.4 24 128.5 24 Z M119.5 45.2 C124 45.2 127.2 42.1 127.2 38 C127.2 33.9 124 30.8 119.5 30.8 C114.8 30.8 111.2 33.9 111.2 38 C111.2 42.1 114.8 45.2 119.5 45.2 Z"
              fill={inkFill}
            />
          </g>
        </svg>
      ) : (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 64 64"
          width={width}
          height={height}
          role="img"
          aria-label="Hira"
          className={cn("block shrink-0", className)}
        >
          <g transform="translate(5, 0)">
            <rect
              x="10"
              y="10"
              width="10.5"
              height="44"
              rx="2.5"
              fill={inkFill}
            />
            <path
              d="M20.5 34 C20.5 26 26 23.5 32 23.5 C39.5 23.5 44 28.5 44 36 V51.5 C44 52.88 42.88 54 41.5 54 H36 C34.62 54 33.5 52.88 33.5 51.5 V36.5 C33.5 33.2 31.6 31.5 28.8 31.5 C24.5 31.5 20.5 34.5 20.5 39 Z"
              fill={inkFill}
            />
            <circle cx="38.75" cy="15.5" r="5.5" fill={accentFill} />
          </g>
        </svg>
      )}
    </span>
  );
}
