import type { MetadataRoute } from "next";
import { absoluteUrl, getSiteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/opportunities",
          "/opportunities/",
          "/help",
          "/agent-spec",
          "/privacy",
          "/terms",
        ],
        disallow: [
          "/api/",
          "/internal",
          "/dashboard",
          "/invoices",
          "/send",
          "/transactions",
          "/settings",
          "/onboarding",
          "/auth",
          "/pay/",
          "/tg",
          "/opportunities/new",
        ],
      },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: getSiteUrl(),
  };
}
