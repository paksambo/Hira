import Image from "next/image";
import { cn } from "@/lib/utils";

export interface HiraLogoProps {
  size?: number;
  variant?: "wordmark" | "icon";
  tone?: "auto" | "dark";
  priority?: boolean;
  className?: string;
}

const WORDMARK_ASPECT_RATIO = 202 / 64;

export function HiraLogo({
  size = 28,
  variant = "wordmark",
  tone = "auto",
  priority = false,
  className,
}: HiraLogoProps) {
  const height = size;
  const width =
    variant === "wordmark" ? Math.round(size * WORDMARK_ASPECT_RATIO) : size;
  const lightSrc =
    variant === "wordmark"
      ? "/brand/hira-logo-light.svg"
      : "/brand/hira-icon-light.svg";
  const darkSrc =
    variant === "wordmark"
      ? "/brand/hira-logo-dark.svg"
      : "/brand/hira-icon-dark.svg";

  // Trim SVG viewBox left inset (~10/64) on wordmarks so the vertical stem aligns with page headings.
  const opticalOffset = variant === "wordmark" ? "-ml-1" : undefined;

  if (tone === "dark") {
    return (
      <span className={cn("inline-flex shrink-0 items-center", opticalOffset)}>
        <Image
          src={darkSrc}
          alt="Hira"
          width={width}
          height={height}
          priority={priority}
          className={cn("h-auto", className)}
          style={{ width, height }}
        />
      </span>
    );
  }

  return (
    <span className={cn("inline-flex shrink-0 items-center", opticalOffset)}>
      <Image
        src={lightSrc}
        alt="Hira"
        width={width}
        height={height}
        priority={priority}
        className={cn("h-auto dark:hidden", className)}
        style={{ width, height }}
      />
      <Image
        src={darkSrc}
        alt="Hira"
        width={width}
        height={height}
        priority={priority}
        className={cn("hidden h-auto dark:block", className)}
        style={{ width, height }}
      />
    </span>
  );
}
