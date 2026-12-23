import { describe, expect, it } from "vitest";
import {
  onboardingSchema,
  resolvePostAuthRoute,
  sanitizeReturnTo,
} from "@/lib/onboarding-schema";

describe("smart post-auth routing (T-04)", () => {
  it("routes new users to /onboarding and preserves safe returnTo", () => {
    expect(resolvePostAuthRoute(false)).toBe("/onboarding");
    expect(resolvePostAuthRoute(false, "/opportunities/123")).toBe(
      "/onboarding?returnTo=%2Fopportunities%2F123"
    );
  });

  it("routes onboarded users directly to /dashboard or safe returnTo", () => {
    expect(resolvePostAuthRoute(true)).toBe("/dashboard");
    expect(resolvePostAuthRoute(true, "/invoices/new")).toBe("/invoices/new");
  });

  it("rejects open redirect targets and auth/onboarding loops", () => {
    expect(sanitizeReturnTo("https://evil.example/phish")).toBeNull();
    expect(sanitizeReturnTo("//evil.example/phish")).toBeNull();
    expect(sanitizeReturnTo("/auth")).toBeNull();
    expect(sanitizeReturnTo("/onboarding")).toBeNull();
    expect(resolvePostAuthRoute(true, "https://evil.example")).toBe("/dashboard");
  });
});

describe("onboarding validation schema (T-04)", () => {
  it("accepts valid talent profile with Unicode name and supported payout asset", () => {
    const parsed = onboardingSchema.safeParse({
      defaultMode: "TALENT",
      displayName: "Raka Pratama — Studio",
      email: "Raka@Example.com",
      telegramHandle: "@raka_dev",
      defaultPayoutChainId: 8453,
      defaultPayoutToken: "IDRX",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe("raka@example.com");
      expect(parsed.data.telegramHandle).toBe("raka_dev");
    }
  });

  it("accepts company profile without default payout selection", () => {
    const parsed = onboardingSchema.safeParse({
      defaultMode: "COMPANY",
      displayName: "Acme Labs",
      email: "",
      telegramHandle: "",
      defaultPayoutChainId: null,
      defaultPayoutToken: null,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects unsupported token on selected network (e.g. IDRX on Ethereum)", () => {
    const parsed = onboardingSchema.safeParse({
      defaultMode: "TALENT",
      displayName: "Budi",
      defaultPayoutChainId: 1,
      defaultPayoutToken: "IDRX",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects non-whitelisted chain ID", () => {
    const parsed = onboardingSchema.safeParse({
      defaultMode: "TALENT",
      displayName: "Budi",
      defaultPayoutChainId: 10,
      defaultPayoutToken: "USDC",
    });
    expect(parsed.success).toBe(false);
  });
});
