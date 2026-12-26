import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@react-pdf/renderer"],
  async headers() {
    return [
      {
        source: "/:path*",
        // Static security headers (including HSTS in prod). Per-request nonce CSP
        // and route-aware X-Frame-Options (excluding /tg for Telegram Mini App)
        // are attached authoritatively by src/middleware.ts.
        headers: buildSecurityHeaders(undefined, {
          includeCsp: false,
          includeFrameOptions: false,
        }),
      },
    ];
  },
  turbopack: {
    resolveAlias: {
      "@stripe/stripe-js": "./src/lib/stubs/stripe-js.ts",
      "@stripe/stripe-js/pure": "./src/lib/stubs/stripe-js.ts",
      "pino-pretty": "./src/lib/stubs/empty.ts",
      lokijs: "./src/lib/stubs/empty.ts",
      encoding: "./src/lib/stubs/empty.ts",
    },
  },
  webpack: (config) => {
    // Privy / WalletConnect optional modules not used in Hira v0.1
    config.externals.push("pino-pretty", "lokijs", "encoding");
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      "@stripe/stripe-js": false,
      "@stripe/stripe-js/pure": false,
    };
    return config;
  },
};

export default nextConfig;
