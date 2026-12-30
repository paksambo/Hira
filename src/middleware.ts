import { NextResponse, type NextRequest } from "next/server";
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  generateCspNonce,
} from "@/lib/security-headers";

export function middleware(request: NextRequest) {
  const isProd = process.env.NODE_ENV === "production";
  const pathname = request.nextUrl.pathname;
  const isApiRoute = pathname.startsWith("/api/");
  const allowTelegramMiniApp = pathname === "/tg" || pathname.startsWith("/tg/");
  const nonce = isApiRoute ? undefined : generateCspNonce();
  const csp = buildContentSecurityPolicy(isProd, nonce, allowTelegramMiniApp);

  const requestHeaders = new Headers(request.headers);
  if (nonce) {
    requestHeaders.set("x-nonce", nonce);
  }
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  for (const header of buildSecurityHeaders(isProd, {
    nonce,
    allowTelegramMiniApp,
  })) {
    response.headers.set(header.key, header.value);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|opengraph-image|twitter-image|brand/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
