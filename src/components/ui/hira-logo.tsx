import Image from "next/image";
import { cn } from "@/lib/utils";

export interface HiraLogoProps {
  size?: number;
  variant?: "wordmark" | "icon";
  priority?: boolean;
  className?: string;
}

const WORDMARK_ASPECT_RATIO = 202 / 64;

export function HiraLogo({
  size = 28,
  variant = "wordmark",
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

  return (
    <span className="inline-flex shrink-0 items-center">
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
