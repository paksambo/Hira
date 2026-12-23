import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@react-pdf/renderer"],
  webpack: (config) => {
    // Privy / WalletConnect optional modules not used in Hira v0.1
    config.externals.push("pino-pretty", "lokijs", "encoding");
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      "@stripe/stripe-js": false,
    };
    return config;
  },
};

export default nextConfig;
