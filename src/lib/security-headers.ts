export interface SecurityHeader {
  readonly key: string;
  readonly value: string;
}

export function buildSecurityHeaders(
  isProd = process.env.NODE_ENV === "production"
): SecurityHeader[] {
  const cspDirectives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"} https://auth.privy.io https://challenges.cloudflare.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.privy.io https://explorer-api.walletconnect.com https://*.walletconnect.com https://*.walletconnect.org",
    "font-src 'self' data:",
    "connect-src 'self' https://auth.privy.io https://*.privy.io https://*.privy.systems https://challenges.cloudflare.com https://explorer-api.walletconnect.com https://verify.walletconnect.com https://verify.walletconnect.org https://pulse.walletconnect.org https://api.web3modal.org https://li.quest https://*.li.quest wss://relay.walletconnect.com wss://relay.walletconnect.org wss://*.walletconnect.com wss://*.walletconnect.org wss://www.walletlink.org https://ethereum.reth.rs https://arb1.arbitrum.io https://56.rpc.thirdweb.com https://mainnet.base.org https://polygon.drpc.org https://eth.merkle.io https://cloudflare-eth.com https://*.publicnode.com https://*.llamarpc.com https://*.drpc.org https://*.alchemy.com https://*.infura.io https://rpc.ankr.com",
    "frame-src 'self' https://auth.privy.io https://verify.walletconnect.com https://verify.walletconnect.org https://challenges.cloudflare.com",
    "child-src 'self' https://auth.privy.io",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProd ? ["upgrade-insecure-requests"] : []),
  ];

  return [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    },
    { key: "Content-Security-Policy", value: cspDirectives.join("; ") },
  ];
}
