import { z } from "zod";
import { isSupportedChainId } from "@/config/chains";
import { getTokenBySymbol, SUPPORTED_TOKEN_SYMBOLS } from "@/config/tokens";
import { USER_MODES } from "@/db/schema";

const optionalEmailSchema = z
  .string()
  .trim()
  .refine(
    (val) => val === "" || z.email().safeParse(val).success,
    "Enter a valid email address."
  )
  .transform((val) => (val === "" ? null : val.toLowerCase()));

const optionalTelegramSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/^@+/, ""))
  .refine(
    (val) => val === "" || /^[a-zA-Z0-9_]{3,32}$/.test(val),
    "Telegram handle must be 3 to 32 letters, numbers, or underscores."
  )
  .transform((val) => (val === "" ? null : val));

export const onboardingSchema = z
  .object({
    defaultMode: z.enum(USER_MODES),
    displayName: z
      .string()
      .trim()
      .min(2, "Display name must be at least 2 characters.")
      .max(80, "Display name must be 80 characters or fewer."),
    email: optionalEmailSchema.optional(),
    telegramHandle: optionalTelegramSchema.optional(),
    defaultPayoutChainId: z
      .number()
      .int()
      .refine((id) => isSupportedChainId(id), "Select a supported payout network.")
      .nullable()
      .optional(),
    defaultPayoutToken: z
      .enum(SUPPORTED_TOKEN_SYMBOLS)
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    const hasChain = data.defaultPayoutChainId != null;
    const hasToken = data.defaultPayoutToken != null;

    if (hasChain !== hasToken) {
      ctx.addIssue({
        code: "custom",
        path: [hasChain ? "defaultPayoutToken" : "defaultPayoutChainId"],
        message: "Select both a default payout network and asset.",
      });
      return;
    }

    if (hasChain && hasToken) {
      const token = getTokenBySymbol(
        data.defaultPayoutChainId!,
        data.defaultPayoutToken!
      );
      if (!token) {
        ctx.addIssue({
          code: "custom",
          path: ["defaultPayoutToken"],
          message: `${data.defaultPayoutToken} is not supported on the selected network.`,
        });
      }
    }
  });

export type OnboardingInput = z.input<typeof onboardingSchema>;
export type OnboardingPayload = z.output<typeof onboardingSchema>;

export function sanitizeReturnTo(returnTo?: string | null): string | null {
  if (!returnTo) return null;
  const trimmed = returnTo.trim();
  // Reject protocol-relative or external URLs to prevent open redirects.
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed === "/auth" || trimmed.startsWith("/auth?")) return null;
  if (trimmed === "/onboarding" || trimmed.startsWith("/onboarding?")) return null;
  return trimmed;
}

export function resolvePostAuthRoute(
  onboardingCompleted: boolean,
  returnTo?: string | null
): string {
  const safeReturnTo = sanitizeReturnTo(returnTo);
  if (!onboardingCompleted) {
    return safeReturnTo
      ? `/onboarding?returnTo=${encodeURIComponent(safeReturnTo)}`
      : "/onboarding";
  }
  return safeReturnTo ?? "/dashboard";
}
