export interface SecurityHeader {
  readonly key: string;
  readonly value: string;
}

export interface SecurityHeaderOptions {
  /**
   * Per-request cryptographic nonce (base64) injected by Next.js middleware.
   * When provided in production, authorizes trusted runtime/theme scripts
   * via `'nonce-<value>' 'strict-dynamic'` without `'unsafe-inline'`.
   */
  readonly nonce?: string;
  /**
   * Whether to include the `Content-Security-Policy` header.
   * `next.config.ts` sets `includeCsp: false` because `src/middleware.ts`
   * emits the authoritative per-request CSP header with a fresh nonce
   * (preventing duplicate/conflicting CSP headers).
   */
  readonly includeCsp?: boolean;
  /**
   * Whether to include the `X-Frame-Options` header.
   * `next.config.ts` sets `includeFrameOptions: false` because `src/middleware.ts`
   * enforces `X-Frame-Options: DENY` on all non-`/tg` routes while allowing
   * Telegram Mini App framing on `/tg`.
   */
  readonly includeFrameOptions?: boolean;
  /**
   * Allow embedding inside Telegram Mini App webviews (only enabled for `/tg`).
   */
  readonly allowTelegramMiniApp?: boolean;
}

const SAFE_NONCE_REGEX = /^[A-Za-z0-9+/=_-]{16,128}$/;

export const HSTS_HEADER_VALUE =
  "max-age=63072000; includeSubDomains; preload";

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function buildScriptSrcDirective(
  isProd: boolean,
  nonce?: string,
  allowTelegramMiniApp = false
): string {
  const trustedScriptOrigins = allowTelegramMiniApp
    ? "https://auth.privy.io https://challenges.cloudflare.com https://telegram.org"
    : "https://auth.privy.io https://challenges.cloudflare.com";

  if (!isProd) {
    return `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${trustedScriptOrigins}`;
  }

  const trimmedNonce = nonce?.trim();
  if (trimmedNonce && SAFE_NONCE_REGEX.test(trimmedNonce)) {
    return `script-src 'self' 'nonce-${trimmedNonce}' 'strict-dynamic' ${trustedScriptOrigins}`;
  }

  return `script-src 'self' ${trustedScriptOrigins}`;
}

export function buildContentSecurityPolicy(
  isProd = process.env.NODE_ENV === "production",
  nonce?: string,
  allowTelegramMiniApp = false
): string {
  const cspDirectives = [
    "default-src 'self'",
    buildScriptSrcDirective(isProd, nonce, allowTelegramMiniApp),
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
    allowTelegramMiniApp
      ? "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
      : "frame-ancestors 'none'",
    ...(isProd ? ["upgrade-insecure-requests"] : []),
  ];

  return cspDirectives.join("; ");
}

export function buildSecurityHeaders(
  isProd = process.env.NODE_ENV === "production",
  options: SecurityHeaderOptions = {}
): SecurityHeader[] {
  const includeCsp = options.includeCsp ?? true;
  const includeFrameOptions = options.includeFrameOptions ?? true;
  const allowTelegramMiniApp = options.allowTelegramMiniApp ?? false;

  const headers: SecurityHeader[] = [
    ...(!includeFrameOptions || allowTelegramMiniApp
      ? []
      : [{ key: "X-Frame-Options", value: "DENY" }]),
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    },
  ];

  if (isProd) {
    headers.push({
      key: "Strict-Transport-Security",
      value: HSTS_HEADER_VALUE,
    });
  }

  if (includeCsp) {
    headers.push({
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy(
        isProd,
        options.nonce,
        allowTelegramMiniApp
      ),
    });
  }

  return headers;
}
