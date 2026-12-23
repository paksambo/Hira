import Image from "next/image";
import { cn } from "@/lib/utils";

export interface HiraLogoProps {
  width?: number;
  height?: number;
  priority?: boolean;
  className?: string;
}

export function HiraLogo({
  width = 88,
  height = 28,
  priority = false,
  className = "h-7 w-auto",
}: HiraLogoProps) {
  return (
    <span className="inline-flex items-center">
      <Image
        src="/brand/hira-logo-light.svg"
        alt="Hira"
        width={width}
        height={height}
        priority={priority}
        className={cn("dark:hidden", className)}
      />
      <Image
        src="/brand/hira-logo-dark.svg"
        alt="Hira"
        width={width}
        height={height}
        priority={priority}
        className={cn("hidden dark:block", className)}
      />
    </span>
  );
}
