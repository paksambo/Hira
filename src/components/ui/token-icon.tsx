import * as React from "react";
import { cn } from "@/lib/utils";

export interface TokenIconProps {
  readonly symbol: string;
  readonly size?: number;
  readonly className?: string;
}

export function TokenIcon({ symbol, size = 20, className }: TokenIconProps) {
  const normalized = symbol.trim().toUpperCase();

  if (normalized === "USDC") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0 rounded-full", className)}
      >
        <circle cx="16" cy="16" r="16" fill="#2775CA" />
        <path
          d="M12.2 8.9A7.8 7.8 0 0 0 12.2 23.1M19.8 8.9A7.8 7.8 0 0 1 19.8 23.1"
          stroke="#FFFFFF"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M16 9.2V22.8M18.6 13.1C18.6 11.7 17.4 10.9 15.9 10.9C14.3 10.9 13.3 11.7 13.3 12.9C13.3 14.2 14.3 14.8 16 15.2C17.8 15.6 18.9 16.3 18.9 17.8C18.9 19.3 17.6 20.3 15.8 20.3C14.1 20.3 13 19.4 12.9 18"
          stroke="#FFFFFF"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (normalized === "USDT") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0 rounded-full", className)}
      >
        <circle cx="16" cy="16" r="16" fill="#26A17B" />
        <path
          d="M9.5 10.5H22.5M16 10.5V22.5"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <ellipse
          cx="16"
          cy="15.8"
          rx="7.2"
          ry="2.2"
          stroke="#FFFFFF"
          strokeWidth="1.8"
        />
      </svg>
    );
  }

  if (normalized === "DAI") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0 rounded-full", className)}
      >
        <circle cx="16" cy="16" r="16" fill="#F5AC37" />
        <path
          d="M11.5 9.8H16.2C19.8 9.8 22.3 12.4 22.3 16C22.3 19.6 19.8 22.2 16.2 22.2H11.5V9.8Z"
          stroke="#FFFFFF"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M9.2 14.2H23.2M9.2 17.8H23.2"
          stroke="#FFFFFF"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (normalized === "IDRX") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0 rounded-full", className)}
      >
        <circle cx="16" cy="16" r="16" fill="#DC2626" />
        <circle
          cx="16"
          cy="16"
          r="13.2"
          stroke="#FFFFFF"
          strokeOpacity="0.35"
          strokeWidth="1.2"
        />
        <text
          x="16"
          y="20"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="11.5"
          fontWeight="700"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="-0.4"
        >
          Rp
        </text>
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 rounded-full", className)}
    >
      <circle cx="16" cy="16" r="16" fill="#52525B" />
      <text
        x="16"
        y="20"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="12"
        fontWeight="700"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        {normalized.slice(0, 2) || "$"}
      </text>
    </svg>
  );
}
