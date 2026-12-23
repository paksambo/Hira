import Image from "next/image";
import { cn } from "@/lib/utils";

export interface HiraLogoProps {
  size?: number;
  priority?: boolean;
  className?: string;
}

export function HiraLogo({
  size = 32,
  priority = false,
  className,
}: HiraLogoProps) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center">
      <Image
        src="/brand/hira-icon-light.svg"
        alt="Hira"
        width={size}
        height={size}
        priority={priority}
        className={cn("dark:hidden", className)}
      />
      <Image
        src="/brand/hira-icon-dark.svg"
        alt="Hira"
        width={size}
        height={size}
        priority={priority}
        className={cn("hidden dark:block", className)}
      />
    </span>
  );
}
