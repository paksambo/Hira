import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  countOpportunitySubmissionsRls,
  isSameWalletAsOpportunityCreatorRls,
  withRlsContext,
} from "@/db";
import { opportunities, submissions } from "@/db/schema";
import { getOrCreateAuthenticatedUser } from "@/lib/auth";
import {
  buildSubmissionMasterAad,
  encryptHandover,
  sha256Hex,
} from "@/lib/crypto";
import { checkDistributedRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { verifySafeUrl } from "@/lib/url-safety";
import { handleOpportunityApiError } from "../../_lib";

const DATA_IMAGE_URI_REGEX =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_DATA_URI_LENGTH = 1_500_000;
const MAX_SUBMISSIONS_PER_USER_PER_BOUNTY = 3;
const MAX_SUBMISSIONS_PER_BOUNTY = 50;
const inFlightSubmissions = new Set<string>();

const submissionSchema = z.object({
  previewUrl: z.string().trim().min(1, "Preview URL or watermarked image is required."),
  previewSummary: z.string().trim().max(500).optional().nullable(),
  masterUrl: z
    .string()
    .trim()
    .min(1, "Locked master link is required.")
    .max(2048, "Locked master link is too long."),
  masterNote: z.string().trim().max(1000).optional().nullable(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  let inFlightKey: string | null = null;
  try {
    const user = await getOrCreateAuthenticatedUser(request);
    const rate = await checkDistributedRateLimit({
      key: `submissions-create:${user.id}`,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return rateLimitResponse(rate);
    }

    const hourlyRate = await checkDistributedRateLimit({
      key: `submissions-create-hourly:${user.id}`,
      limit: 30,
      windowMs: 3_600_000,
    });
    if (!hourlyRate.allowed) {
      return rateLimitResponse(hourlyRate);
    }

    const { id } = await context.params;
    const bountyRate = await checkDistributedRateLimit({
      key: `submissions-bounty:${id}`,
      limit: 25,
      windowMs: 60_000,
    });
    if (!bountyRate.allowed) {
      return rateLimitResponse(bountyRate);
    }

    const precheck = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const [oppRow] = await tx
          .select()
          .from(opportunities)
          .where(eq(opportunities.id, id))
          .limit(1);

        if (!oppRow) {
          return { kind: "not_found" as const };
        }

        const sameWallet =
          oppRow.creatorId && oppRow.creatorId !== user.id && user.walletAddress
            ? await isSameWalletAsOpportunityCreatorRls(tx, oppRow.id)
            : false;

        const totalCount = await countOpportunitySubmissionsRls(tx, oppRow.id);
        const userRows = await tx
          .select({ id: submissions.id })
          .from(submissions)
          .where(eq(submissions.opportunityId, oppRow.id));

        return {
          kind: "ok" as const,
          opp: oppRow,
          sameWallet,
          totalCount,
          userCount: userRows.length,
        };
      }
    );

    if (precheck.kind === "not_found") {
      return NextResponse.json({ error: "Opportunity not found." }, { status: 404 });
    }
    const { opp, sameWallet, totalCount, userCount } = precheck;
    if (opp.origin !== "NATIVE" || opp.jobType !== "BOUNTY") {
      return NextResponse.json(
        { error: "Submissions are only supported on native bounty postings." },
        { status: 400 }
      );
    }
    if (opp.creatorId === user.id) {
      return NextResponse.json(
        { error: "You cannot submit work to your own bounty." },
        { status: 409 }
      );
    }
    if (sameWallet) {
      return NextResponse.json(
        { error: "You cannot submit work to a bounty created by your own wallet." },
        { status: 409 }
      );
    }
    if (opp.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "This bounty is no longer accepting submissions." },
        { status: 409 }
      );
    }
    if (opp.deadlineAt && opp.deadlineAt.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "This bounty submission deadline has passed." },
        { status: 409 }
      );
    }

    const lockKey = `${opp.id}:${user.id}`;
    if (inFlightSubmissions.has(lockKey)) {
      return NextResponse.json(
        { error: "A submission for this bounty is already being processed." },
        { status: 409 }
      );
    }
    inFlightSubmissions.add(lockKey);
    inFlightKey = lockKey;

    if (totalCount >= MAX_SUBMISSIONS_PER_BOUNTY) {
      return NextResponse.json(
        {
          error: `This bounty has reached the maximum of ${MAX_SUBMISSIONS_PER_BOUNTY} submissions.`,
        },
        { status: 409 }
      );
    }

    if (userCount >= MAX_SUBMISSIONS_PER_USER_PER_BOUNTY) {
      return NextResponse.json(
        {
          error: `You have reached the maximum of ${MAX_SUBMISSIONS_PER_USER_PER_BOUNTY} submissions for this bounty.`,
        },
        { status: 409 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = submissionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Please review the submission fields.",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { previewUrl, previewSummary, masterUrl, masterNote } = parsed.data;

    let normalizedPreviewUrl = previewUrl;
    if (previewUrl.startsWith("data:")) {
      if (
        previewUrl.length > MAX_DATA_URI_LENGTH ||
        !DATA_IMAGE_URI_REGEX.test(previewUrl)
      ) {
        return NextResponse.json(
          {
            error:
              "Preview image must be a valid PNG, JPEG, or WebP watermarked image under 1 MB.",
          },
          { status: 400 }
        );
      }
    } else {
      const previewCheck = await verifySafeUrl(previewUrl);
      if (!previewCheck.safe || !previewCheck.normalizedUrl) {
        const isUnconfigured =
          previewCheck.reason === "SAFETY_SCAN_UNCONFIGURED";
        const isPending = previewCheck.reason === "SAFETY_SCAN_PENDING";
        return NextResponse.json(
          {
            error: isUnconfigured
              ? "URL safety verification service is not configured."
              : isPending
                ? "Preview link was submitted for safety scanning and is still pending verification. Retry shortly."
                : "Preview link must be an allowlisted, verified safe HTTPS URL.",
            reason: previewCheck.reason,
          },
          { status: isUnconfigured || isPending ? 503 : 400 }
        );
      }
      normalizedPreviewUrl = previewCheck.normalizedUrl;
    }

    const masterCheck = await verifySafeUrl(masterUrl);
    if (!masterCheck.safe || !masterCheck.normalizedUrl) {
      const isUnconfigured = masterCheck.reason === "SAFETY_SCAN_UNCONFIGURED";
      const isPending = masterCheck.reason === "SAFETY_SCAN_PENDING";
      return NextResponse.json(
        {
          error: isUnconfigured
            ? "URL safety verification service is not configured."
            : isPending
              ? "Master file link was submitted for safety scanning and is still pending verification. Retry shortly."
              : "Master file link must be an allowlisted, verified safe HTTPS URL.",
          reason: masterCheck.reason,
        },
        { status: isUnconfigured || isPending ? 503 : 400 }
      );
    }

    const submissionId = nanoid();
    const encrypted = encryptHandover(
      JSON.stringify({
        url: masterCheck.normalizedUrl,
        note: masterNote ?? "",
      }),
      { aad: buildSubmissionMasterAad(submissionId) }
    );

    const createdAt = new Date();
    const proofSha256 = sha256Hex(
      `${normalizedPreviewUrl}|${masterCheck.normalizedUrl}|${user.walletAddress.toLowerCase()}|${createdAt.toISOString()}`
    );

    // Re-verify per-bounty and per-user quotas after async URL verification inside an RLS transaction.
    const insertResult = await withRlsContext(
      { userId: user.id, walletAddress: user.walletAddress },
      async (tx) => {
        const latestTotalCount = await countOpportunitySubmissionsRls(tx, opp.id);
        if (latestTotalCount >= MAX_SUBMISSIONS_PER_BOUNTY) {
          return {
            kind: "error" as const,
            error: `This bounty has reached the maximum of ${MAX_SUBMISSIONS_PER_BOUNTY} submissions.`,
          };
        }

        const latestUserRows = await tx
          .select({ id: submissions.id })
          .from(submissions)
          .where(eq(submissions.opportunityId, opp.id));

        if (latestUserRows.length >= MAX_SUBMISSIONS_PER_USER_PER_BOUNTY) {
          return {
            kind: "error" as const,
            error: `You have reached the maximum of ${MAX_SUBMISSIONS_PER_USER_PER_BOUNTY} submissions for this bounty.`,
          };
        }

        const [created] = await tx
          .insert(submissions)
          .values({
            id: submissionId,
            opportunityId: opp.id,
            talentId: user.id,
            previewUrl: normalizedPreviewUrl,
            previewSummary: previewSummary || null,
            masterCiphertext: encrypted.ciphertext,
            masterIv: encrypted.iv,
            masterAuthTag: encrypted.authTag,
            proofSha256,
            status: "SUBMITTED",
            invoiceId: null,
            createdAt,
          })
          .returning({
            id: submissions.id,
            opportunityId: submissions.opportunityId,
            talentId: submissions.talentId,
            previewUrl: submissions.previewUrl,
            previewSummary: submissions.previewSummary,
            proofSha256: submissions.proofSha256,
            status: submissions.status,
            invoiceId: submissions.invoiceId,
            createdAt: submissions.createdAt,
          });

        return { kind: "ok" as const, created };
      }
    );

    if (insertResult.kind === "error") {
      return NextResponse.json({ error: insertResult.error }, { status: 409 });
    }

    return NextResponse.json({ submission: insertResult.created }, { status: 201 });
  } catch (error) {
    return handleOpportunityApiError(error, "Unable to submit bounty entry.");
  } finally {
    if (inFlightKey) {
      inFlightSubmissions.delete(inFlightKey);
    }
  }
}
