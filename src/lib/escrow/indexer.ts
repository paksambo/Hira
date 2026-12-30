import { and, asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { parseEventLogs, type Log } from "viem";
import { isSupportedEscrowChainId, type EscrowChainId } from "@/config/chains";
import { getEscrowDeployment } from "@/config/escrow-contracts";
import { withRlsContext } from "@/db";
import {
  escrowContracts,
  escrowDisputes,
  escrowEvents,
  escrowEvidence,
  escrowMilestones,
  type EscrowMilestoneStatus,
  type EscrowStatus,
} from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { formatTokenAmount } from "@/lib/money";
import { getPublicClient } from "@/lib/rpc";
import { HIRA_ESCROW_LIFI_RECEIVER_ABI, HIRA_ESCROW_VAULT_ABI } from "./abi";

export interface EscrowSyncClient {
  getTransactionReceipt: (args: { hash: `0x${string}` }) => Promise<{
    status: "success" | "reverted" | string;
    blockNumber: bigint;
    logs: readonly Log[];
  }>;
}

export interface SyncEscrowTxResult {
  readonly ok: boolean;
  readonly processedEvents: number;
  readonly skippedDuplicates: number;
  readonly eventNames: readonly string[];
  readonly error?: string;
  readonly code?:
    | "ESCROW_NOT_FOUND"
    | "UNSUPPORTED_CHAIN"
    | "VAULT_NOT_CONFIGURED"
    | "TX_REVERTED"
    | "TX_NOT_FOUND"
    | "NO_MATCHING_EVENTS"
    | "RPC_UNAVAILABLE";
}

const SOLIDITY_ESCROW_STATUS_MAP: Record<number, EscrowStatus> = {
  0: "AWAITING_DEPLOYMENT",
  1: "CREATED",
  2: "ACTIVE",
  3: "COMPLETED",
  4: "CANCELLED",
};

const SOLIDITY_MILESTONE_STATUS_MAP: Record<number, EscrowMilestoneStatus> = {
  0: "UNFUNDED",
  1: "FUNDED",
  2: "DELIVERED",
  3: "REVISION_REQUESTED",
  4: "DISPUTED",
  5: "RELEASED",
  6: "REFUNDED",
  7: "SPLIT_SETTLED",
};

function serializeBigInts(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    typeof v === "bigint" ? v.toString() : v
  );
}

/**
 * Verifies an on-chain transaction receipt against the official HiraEscrowVault
 * and HiraEscrowLifiReceiver contracts and atomically reconciles DB state via RLS.
 * Strictly idempotent via unique index `(chainId, txHash, logIndex)`.
 */
export async function syncEscrowTransaction(
  params: {
    readonly escrowId: string;
    readonly txHash: `0x${string}`;
    readonly actorUserId?: string | null;
    readonly actorWallet?: string | null;
  },
  deps: {
    readonly getClient?: (chainId: EscrowChainId) => EscrowSyncClient;
  } = {}
): Promise<SyncEscrowTxResult> {
  const escrow = await withRlsContext(
    {
      userId: params.actorUserId,
      walletAddress: params.actorWallet,
      escrowId: params.escrowId,
      accessMode: "escrow_sync",
    },
    async (tx) => {
      const [row] = await tx
        .select()
        .from(escrowContracts)
        .where(eq(escrowContracts.id, params.escrowId))
        .limit(1);
      return row ?? null;
    }
  );

  if (!escrow) {
    return {
      ok: false,
      processedEvents: 0,
      skippedDuplicates: 0,
      eventNames: [],
      code: "ESCROW_NOT_FOUND",
      error: "Escrow contract not found.",
    };
  }

  if (!isSupportedEscrowChainId(escrow.chainId)) {
    return {
      ok: false,
      processedEvents: 0,
      skippedDuplicates: 0,
      eventNames: [],
      code: "UNSUPPORTED_CHAIN",
      error: "Escrow network is not supported.",
    };
  }

  const deployment = getEscrowDeployment(escrow.chainId);
  const vaultAddress = (
    escrow.contractAddress ?? deployment.vaultAddress
  )?.toLowerCase();
  if (!vaultAddress) {
    return {
      ok: false,
      processedEvents: 0,
      skippedDuplicates: 0,
      eventNames: [],
      code: "VAULT_NOT_CONFIGURED",
      error: "Escrow vault contract address is not configured for this network.",
    };
  }
  const receiverAddress = deployment.lifiReceiverAddress?.toLowerCase() ?? null;

  const client = (deps.getClient ?? getPublicClient)(escrow.chainId);
  let receipt: {
    status: "success" | "reverted" | string;
    blockNumber: bigint;
    logs: readonly Log[];
  };

  try {
    receipt = await client.getTransactionReceipt({ hash: params.txHash });
  } catch (err) {
    const msg =
      err && typeof err === "object" && "message" in err
        ? String(err.message).toLowerCase()
        : "";
    if (msg.includes("not found") || msg.includes("could not be found")) {
      return {
        ok: false,
        processedEvents: 0,
        skippedDuplicates: 0,
        eventNames: [],
        code: "TX_NOT_FOUND",
        error: "Transaction receipt is not confirmed on-chain yet.",
      };
    }
    return {
      ok: false,
      processedEvents: 0,
      skippedDuplicates: 0,
      eventNames: [],
      code: "RPC_UNAVAILABLE",
      error: "Unable to query transaction receipt from RPC right now.",
    };
  }

  if (receipt.status !== "success") {
    return {
      ok: false,
      processedEvents: 0,
      skippedDuplicates: 0,
      eventNames: [],
      code: "TX_REVERTED",
      error: "On-chain transaction reverted.",
    };
  }

  const vaultLogs = receipt.logs.filter(
    (log) => log.address.toLowerCase() === vaultAddress
  );
  const receiverLogs = receiverAddress
    ? receipt.logs.filter(
        (log) => log.address.toLowerCase() === receiverAddress
      )
    : [];

  const parsedVaultEvents = parseEventLogs({
    abi: HIRA_ESCROW_VAULT_ABI,
    logs: vaultLogs,
    strict: false,
  });
  const parsedReceiverEvents = parseEventLogs({
    abi: HIRA_ESCROW_LIFI_RECEIVER_ABI,
    logs: receiverLogs,
    strict: false,
  });

  const expectedOnchainId = escrow.onchainEscrowId?.toLowerCase();
  const matchingVaultEvents = parsedVaultEvents.filter((ev) => {
    const args = ev.args as Record<string, unknown> | undefined;
    const evEscrowId =
      typeof args?.escrowId === "string"
        ? args.escrowId.toLowerCase()
        : undefined;
    return !expectedOnchainId || evEscrowId === expectedOnchainId;
  });
  const matchingReceiverEvents = parsedReceiverEvents.filter((ev) => {
    const args = ev.args as Record<string, unknown> | undefined;
    const evEscrowId =
      typeof args?.escrowId === "string"
        ? args.escrowId.toLowerCase()
        : undefined;
    return !expectedOnchainId || evEscrowId === expectedOnchainId;
  });

  if (
    matchingVaultEvents.length === 0 &&
    matchingReceiverEvents.length === 0
  ) {
    return {
      ok: false,
      processedEvents: 0,
      skippedDuplicates: 0,
      eventNames: [],
      code: "NO_MATCHING_EVENTS",
      error: "Transaction did not emit any events for this escrow contract.",
    };
  }

  const normalizedTxHash = params.txHash.toLowerCase();
  const now = new Date();

  return withRlsContext(
    {
      userId: params.actorUserId ?? escrow.payerUserId,
      walletAddress: params.actorWallet ?? escrow.payerAddress,
      escrowId: escrow.id,
      accessMode: "escrow_sync",
    },
    async (tx) => {
      const existingMilestones = await tx
        .select()
        .from(escrowMilestones)
        .where(eq(escrowMilestones.escrowId, escrow.id))
        .orderBy(asc(escrowMilestones.milestoneIndex));

      const milestoneByIndex = new Map(
        existingMilestones.map((m) => [m.milestoneIndex, m])
      );

      let processedEvents = 0;
      let skippedDuplicates = 0;
      const processedEventNames: string[] = [];

      let fundedDelta = 0n;
      let releasedDelta = 0n;
      let refundedDelta = 0n;
      let nextEscrowStatus: EscrowStatus = escrow.status;
      let updatedOnchainId = escrow.onchainEscrowId;
      let updatedArbiter = escrow.arbiterAddress;
      let updatedPlatformFee = escrow.platformFeeBps;
      let updatedArbiterFee = escrow.arbiterFeeBps;
      let updatedCreateTx = escrow.createTxHash;
      let updatedCreatedOnchainAt = escrow.createdOnchainAt;

      for (const ev of matchingVaultEvents) {
        const logIndex = Number(ev.logIndex ?? 0);
        const inserted = await tx
          .insert(escrowEvents)
          .values({
            id: nanoid(),
            escrowId: escrow.id,
            chainId: escrow.chainId,
            contractAddress: vaultAddress,
            txHash: normalizedTxHash,
            logIndex,
            blockNumber: receipt.blockNumber.toString(),
            eventName: ev.eventName,
            payloadJson: serializeBigInts(ev.args ?? {}),
          })
          .onConflictDoNothing({
            target: [
              escrowEvents.chainId,
              escrowEvents.txHash,
              escrowEvents.logIndex,
            ],
          })
          .returning({ id: escrowEvents.id });

        if (inserted.length === 0) {
          skippedDuplicates += 1;
          continue;
        }

        processedEvents += 1;
        processedEventNames.push(ev.eventName);
        const args = (ev.args ?? {}) as Record<string, unknown>;

        switch (ev.eventName) {
          case "EscrowCreated": {
            updatedOnchainId = String(args.escrowId).toLowerCase();
            updatedArbiter = String(args.arbiter).toLowerCase();
            updatedPlatformFee = Number(
              args.platformFeeBps ?? escrow.platformFeeBps
            );
            updatedArbiterFee = Number(
              args.arbiterFeeBps ?? escrow.arbiterFeeBps
            );
            updatedCreateTx = normalizedTxHash;
            updatedCreatedOnchainAt = now;
            if (
              nextEscrowStatus === "AWAITING_DEPLOYMENT" ||
              nextEscrowStatus === "DRAFT"
            ) {
              nextEscrowStatus = "CREATED";
            }
            break;
          }

          case "MilestoneFunded": {
            const idx = Number(args.milestoneIndex);
            const amount = BigInt(String(args.amount ?? "0"));
            const ms = milestoneByIndex.get(idx);
            fundedDelta += amount;
            if (
              nextEscrowStatus === "CREATED" ||
              nextEscrowStatus === "AWAITING_DEPLOYMENT"
            ) {
              nextEscrowStatus = "ACTIVE";
            }
            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({ status: "FUNDED", updatedAt: now })
                .where(eq(escrowMilestones.id, ms.id));
            }
            break;
          }

          case "EscrowCancelled": {
            nextEscrowStatus = "CANCELLED";
            await tx
              .update(escrowMilestones)
              .set({ status: "REFUNDED", settledAt: now, updatedAt: now })
              .where(eq(escrowMilestones.escrowId, escrow.id));
            break;
          }

          case "MilestoneCancelled": {
            const idx = Number(args.milestoneIndex);
            const ms = milestoneByIndex.get(idx);
            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({ status: "REFUNDED", settledAt: now, updatedAt: now })
                .where(eq(escrowMilestones.id, ms.id));
            }
            break;
          }

          case "DeliverableSubmitted": {
            const idx = Number(args.milestoneIndex);
            const ms = milestoneByIndex.get(idx);
            const reviewDeadlineSec = Number(args.reviewDeadline ?? 0);
            const reviewDeadline =
              reviewDeadlineSec > 0
                ? new Date(reviewDeadlineSec * 1000)
                : null;
            const deliverableHash = String(args.deliverableHash ?? "");
            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({
                  status: "DELIVERED",
                  deliverableHash,
                  submittedAt: now,
                  reviewDeadline,
                  updatedAt: now,
                })
                .where(eq(escrowMilestones.id, ms.id));
            }
            break;
          }

          case "RevisionRequested": {
            const idx = Number(args.milestoneIndex);
            const revisionCount = Number(args.revisionCount ?? 1);
            const ms = milestoneByIndex.get(idx);
            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({
                  status: "REVISION_REQUESTED",
                  revisionCount,
                  reviewDeadline: null,
                  updatedAt: now,
                })
                .where(eq(escrowMilestones.id, ms.id));
            }
            break;
          }

          case "MilestoneReleased": {
            const idx = Number(args.milestoneIndex);
            const isAutoRelease = Boolean(args.isAutoRelease);
            const payeeNet = BigInt(String(args.payeeNetAmount ?? "0"));
            const platformFee = BigInt(String(args.platformFee ?? "0"));
            const ms = milestoneByIndex.get(idx);
            releasedDelta += payeeNet + platformFee;
            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({
                  status: "RELEASED",
                  reviewDeadline: null,
                  settledAt: now,
                  releaseTxHash: normalizedTxHash,
                  updatedAt: now,
                })
                .where(eq(escrowMilestones.id, ms.id));

              if (isAutoRelease) {
                const body = `Auto-release timelock triggered on-chain for ${ms.title}.`;
                await tx.insert(escrowEvidence).values({
                  id: nanoid(),
                  escrowId: escrow.id,
                  milestoneId: ms.id,
                  authorRole: "SYSTEM",
                  eventType: "AUTO_RELEASED",
                  body,
                  contentSha256: sha256Hex(body),
                  txHash: normalizedTxHash,
                });
              }
            }
            break;
          }

          case "MilestoneRefunded": {
            const idx = Number(args.milestoneIndex);
            const refundAmount = BigInt(String(args.refundAmount ?? "0"));
            const ms = milestoneByIndex.get(idx);
            refundedDelta += refundAmount;
            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({
                  status: "REFUNDED",
                  settledAt: now,
                  releaseTxHash: normalizedTxHash,
                  updatedAt: now,
                })
                .where(eq(escrowMilestones.id, ms.id));
              const body = `Milestone refunded on-chain (${formatTokenAmount(refundAmount.toString(), escrow.tokenDecimals, 2)} ${escrow.tokenSymbol}).`;
              await tx.insert(escrowEvidence).values({
                id: nanoid(),
                escrowId: escrow.id,
                milestoneId: ms.id,
                authorRole: "SYSTEM",
                eventType: "REFUNDED",
                body,
                contentSha256: sha256Hex(body),
                txHash: normalizedTxHash,
              });
            }
            break;
          }

          case "DisputeOpened": {
            const idx = Number(args.milestoneIndex);
            const openedBy = String(args.openedBy ?? "").toLowerCase();
            const reasonHash = String(args.reasonHash ?? "");
            const ms = milestoneByIndex.get(idx);
            nextEscrowStatus = "DISPUTED";
            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({
                  status: "DISPUTED",
                  reviewDeadline: null,
                  updatedAt: now,
                })
                .where(eq(escrowMilestones.id, ms.id));

              await tx
                .insert(escrowDisputes)
                .values({
                  id: nanoid(),
                  escrowId: escrow.id,
                  milestoneId: ms.id,
                  openedByAddress: openedBy,
                  openedTxHash: normalizedTxHash,
                  status: "OPEN_NEGOTIATION",
                  reasonCategory: "OTHER",
                  reasonSummary: "Dispute opened on-chain.",
                  reasonHash,
                })
                .onConflictDoUpdate({
                  target: escrowDisputes.milestoneId,
                  set: {
                    openedTxHash: normalizedTxHash,
                    status: "OPEN_NEGOTIATION",
                    updatedAt: now,
                  },
                });
            }
            break;
          }

          case "MutualSplitProposed": {
            const idx = Number(args.milestoneIndex);
            const proposer = String(args.proposer ?? "").toLowerCase();
            const payeeBps = Number(args.payeeBps ?? 0);
            const nonce = Number(args.nonce ?? 1);
            const ms = milestoneByIndex.get(idx);
            if (ms) {
              const [dispute] = await tx
                .update(escrowDisputes)
                .set({
                  proposedPayeeBps: payeeBps,
                  splitProposerAddress: proposer,
                  splitProposalNonce: nonce,
                  updatedAt: now,
                })
                .where(eq(escrowDisputes.milestoneId, ms.id))
                .returning();

              const body = `Mutual split proposed on-chain: ${(payeeBps / 100).toFixed(2)}% Talent / ${((10_000 - payeeBps) / 100).toFixed(2)}% Client (nonce #${nonce}).`;
              await tx.insert(escrowEvidence).values({
                id: nanoid(),
                escrowId: escrow.id,
                milestoneId: ms.id,
                disputeId: dispute?.id ?? null,
                authorAddress: proposer,
                authorRole:
                  proposer === escrow.payerAddress.toLowerCase()
                    ? "PAYER"
                    : "PAYEE",
                eventType: "SPLIT_PROPOSED",
                body,
                contentSha256: sha256Hex(body),
                txHash: normalizedTxHash,
              });
            }
            break;
          }

          case "DisputeEscalated": {
            const idx = Number(args.milestoneIndex);
            const escalatedBy = String(args.escalatedBy ?? "").toLowerCase();
            const ms = milestoneByIndex.get(idx);
            if (ms) {
              const [dispute] = await tx
                .update(escrowDisputes)
                .set({
                  status: "ESCALATED_TO_ARBITER",
                  escalatedAt: now,
                  escalateTxHash: normalizedTxHash,
                  updatedAt: now,
                })
                .where(eq(escrowDisputes.milestoneId, ms.id))
                .returning();

              const body =
                "Dispute escalated on-chain to Tier 2 Arbiter review.";
              await tx.insert(escrowEvidence).values({
                id: nanoid(),
                escrowId: escrow.id,
                milestoneId: ms.id,
                disputeId: dispute?.id ?? null,
                authorAddress: escalatedBy,
                authorRole:
                  escalatedBy === escrow.payerAddress.toLowerCase()
                    ? "PAYER"
                    : "PAYEE",
                eventType: "ESCALATED",
                body,
                contentSha256: sha256Hex(body),
                txHash: normalizedTxHash,
              });
            }
            break;
          }

          case "DisputeResolved": {
            const idx = Number(args.milestoneIndex);
            const resolvedBy = String(args.resolvedBy ?? "").toLowerCase();
            const payeeBps = Number(args.payeeBps ?? 0);
            const payeeNet = BigInt(String(args.payeeNetAmount ?? "0"));
            const payerRefund = BigInt(String(args.payerRefundAmount ?? "0"));
            const platformFee = BigInt(String(args.platformFee ?? "0"));
            const resolutionType = Number(args.resolutionType ?? 1);
            const rulingHash = String(args.rulingHash ?? "");
            const ms = milestoneByIndex.get(idx);

            releasedDelta += payeeNet + platformFee;
            refundedDelta += payerRefund;

            const disputeStatus =
              resolutionType === 2
                ? "RESOLVED_ARBITER"
                : resolutionType === 3
                  ? "RESOLVED_TIMEOUT"
                  : "RESOLVED_MUTUAL";

            if (ms) {
              await tx
                .update(escrowMilestones)
                .set({
                  status: "SPLIT_SETTLED",
                  settledAt: now,
                  releaseTxHash: normalizedTxHash,
                  updatedAt: now,
                })
                .where(eq(escrowMilestones.id, ms.id));

              const [dispute] = await tx
                .update(escrowDisputes)
                .set({
                  status: disputeStatus,
                  arbiterRulingPayeeBps: payeeBps,
                  arbiterRulingHash:
                    rulingHash !==
                    "0x0000000000000000000000000000000000000000000000000000000000000000"
                      ? rulingHash
                      : null,
                  resolveTxHash: normalizedTxHash,
                  resolvedAt: now,
                  updatedAt: now,
                })
                .where(eq(escrowDisputes.milestoneId, ms.id))
                .returning();

              const body = `Dispute settled (${disputeStatus.replace("RESOLVED_", "")}): ${(payeeBps / 100).toFixed(2)}% Talent / ${((10_000 - payeeBps) / 100).toFixed(2)}% Client.`;
              await tx.insert(escrowEvidence).values({
                id: nanoid(),
                escrowId: escrow.id,
                milestoneId: ms.id,
                disputeId: dispute?.id ?? null,
                authorAddress: resolvedBy,
                authorRole: resolutionType === 2 ? "ARBITER" : "SYSTEM",
                eventType:
                  resolutionType === 2 ? "ARBITER_RULED" : "SPLIT_ACCEPTED",
                body,
                contentSha256: sha256Hex(body),
                txHash: normalizedTxHash,
              });
            }

            const remainingDisputed = await tx
              .select({ id: escrowMilestones.id })
              .from(escrowMilestones)
              .where(
                and(
                  eq(escrowMilestones.escrowId, escrow.id),
                  eq(escrowMilestones.status, "DISPUTED")
                )
              );
            if (
              remainingDisputed.length === 0 &&
              nextEscrowStatus === "DISPUTED"
            ) {
              nextEscrowStatus = "ACTIVE";
            }
            break;
          }

          case "EscrowCompleted": {
            nextEscrowStatus = "COMPLETED";
            break;
          }

          default:
            break;
        }
      }

      for (const ev of matchingReceiverEvents) {
        const logIndex = Number(ev.logIndex ?? 0);
        const inserted = await tx
          .insert(escrowEvents)
          .values({
            id: nanoid(),
            escrowId: escrow.id,
            chainId: escrow.chainId,
            contractAddress: receiverAddress!,
            txHash: normalizedTxHash,
            logIndex,
            blockNumber: receipt.blockNumber.toString(),
            eventName: ev.eventName,
            payloadJson: serializeBigInts(ev.args ?? {}),
          })
          .onConflictDoNothing({
            target: [
              escrowEvents.chainId,
              escrowEvents.txHash,
              escrowEvents.logIndex,
            ],
          })
          .returning({ id: escrowEvents.id });

        if (inserted.length === 0) {
          skippedDuplicates += 1;
          continue;
        }
        processedEvents += 1;
        processedEventNames.push(ev.eventName);
      }

      if (processedEvents > 0) {
        const nextFunded = BigInt(escrow.fundedAmountUnits) + fundedDelta;
        const nextReleased = BigInt(escrow.releasedAmountUnits) + releasedDelta;
        const nextRefunded = BigInt(escrow.refundedAmountUnits) + refundedDelta;

        await tx
          .update(escrowContracts)
          .set({
            onchainEscrowId: updatedOnchainId,
            contractAddress: vaultAddress,
            arbiterAddress: updatedArbiter,
            platformFeeBps: updatedPlatformFee,
            arbiterFeeBps: updatedArbiterFee,
            createTxHash: updatedCreateTx,
            createdOnchainAt: updatedCreatedOnchainAt,
            fundedAmountUnits: nextFunded.toString(),
            releasedAmountUnits: nextReleased.toString(),
            refundedAmountUnits: nextRefunded.toString(),
            status: nextEscrowStatus,
            updatedAt: now,
          })
          .where(eq(escrowContracts.id, escrow.id));
      }

      return {
        ok: true,
        processedEvents,
        skippedDuplicates,
        eventNames: processedEventNames,
      };
    }
  );
}

/**
 * Reconciles a deployed escrow's state directly from on-chain view calls (`getEscrow`,
 * `getMilestone`, `getDispute`), executed strictly under `withRlsContext`.
 */
export async function reconcileEscrowFromChain(
  escrowId: string
): Promise<{ reconciled: boolean; reason?: string }> {
  const escrow = await withRlsContext(
    { escrowId, accessMode: "escrow_sync" },
    async (tx) => {
      const [row] = await tx
        .select()
        .from(escrowContracts)
        .where(eq(escrowContracts.id, escrowId))
        .limit(1);
      return row ?? null;
    }
  );

  if (!escrow || !escrow.onchainEscrowId) {
    return { reconciled: false, reason: "NOT_DEPLOYED" };
  }
  if (!isSupportedEscrowChainId(escrow.chainId)) {
    return { reconciled: false, reason: "UNSUPPORTED_CHAIN" };
  }

  const vaultAddress = (
    escrow.contractAddress ?? getEscrowDeployment(escrow.chainId).vaultAddress
  ) as `0x${string}` | null;
  if (!vaultAddress) {
    return { reconciled: false, reason: "VAULT_NOT_CONFIGURED" };
  }

  const client = getPublicClient(escrow.chainId);
  const onchainId = escrow.onchainEscrowId as `0x${string}`;

  try {
    const chainEscrow = await client.readContract({
      address: vaultAddress,
      abi: HIRA_ESCROW_VAULT_ABI,
      functionName: "getEscrow",
      args: [onchainId],
    });

    if (Number(chainEscrow.status) === 0) {
      return { reconciled: false, reason: "NOT_FOUND_ONCHAIN" };
    }

    const dbMilestones = await withRlsContext(
      { escrowId: escrow.id, accessMode: "escrow_sync" },
      async (tx) =>
        tx
          .select()
          .from(escrowMilestones)
          .where(eq(escrowMilestones.escrowId, escrow.id))
          .orderBy(asc(escrowMilestones.milestoneIndex))
    );

    const chainStates = await Promise.all(
      dbMilestones.map(async (ms) => {
        const chainMs = await client.readContract({
          address: vaultAddress,
          abi: HIRA_ESCROW_VAULT_ABI,
          functionName: "getMilestone",
          args: [onchainId, ms.milestoneIndex],
        });
        const mappedStatus =
          SOLIDITY_MILESTONE_STATUS_MAP[Number(chainMs.status)] ?? ms.status;
        const chainDispute =
          mappedStatus === "DISPUTED"
            ? await client.readContract({
                address: vaultAddress,
                abi: HIRA_ESCROW_VAULT_ABI,
                functionName: "getDispute",
                args: [onchainId, ms.milestoneIndex],
              })
            : null;
        return { ms, chainMs, mappedStatus, chainDispute };
      })
    );

    const now = new Date();
    await withRlsContext(
      {
        userId: escrow.payerUserId,
        walletAddress: escrow.payerAddress,
        escrowId: escrow.id,
        accessMode: "escrow_sync",
      },
      async (tx) => {
        let anyDisputed = false;
        for (const { ms, chainMs, mappedStatus, chainDispute } of chainStates) {
          if (mappedStatus === "DISPUTED") anyDisputed = true;
          const deadlineSec = Number(chainMs.reviewDeadline);
          const submittedSec = Number(chainMs.submittedAt);
          await tx
            .update(escrowMilestones)
            .set({
              status: mappedStatus,
              revisionCount: Number(chainMs.revisionCount),
              submittedAt:
                submittedSec > 0 ? new Date(submittedSec * 1000) : ms.submittedAt,
              reviewDeadline:
                deadlineSec > 0 ? new Date(deadlineSec * 1000) : null,
              deliverableHash:
                chainMs.deliverableHash !==
                "0x0000000000000000000000000000000000000000000000000000000000000000"
                  ? chainMs.deliverableHash
                  : ms.deliverableHash,
              updatedAt: now,
            })
            .where(eq(escrowMilestones.id, ms.id));

          if (chainDispute) {
            await tx
              .insert(escrowDisputes)
              .values({
                id: nanoid(),
                escrowId: escrow.id,
                milestoneId: ms.id,
                openedByAddress: chainDispute.openedBy.toLowerCase(),
                status: chainDispute.escalated
                  ? "ESCALATED_TO_ARBITER"
                  : "OPEN_NEGOTIATION",
                reasonCategory: "OTHER",
                reasonSummary: "Synced from on-chain dispute state.",
                reasonHash: chainDispute.reasonHash,
                proposedPayeeBps:
                  chainDispute.splitProposalNonce > 0
                    ? Number(chainDispute.proposedPayeeBps)
                    : null,
                splitProposerAddress:
                  chainDispute.splitProposer !==
                  "0x0000000000000000000000000000000000000000"
                    ? chainDispute.splitProposer.toLowerCase()
                    : null,
                splitProposalNonce: Number(chainDispute.splitProposalNonce),
                escalatedAt:
                  Number(chainDispute.escalatedAt) > 0
                    ? new Date(Number(chainDispute.escalatedAt) * 1000)
                    : null,
              })
              .onConflictDoUpdate({
                target: escrowDisputes.milestoneId,
                set: {
                  status: chainDispute.escalated
                    ? "ESCALATED_TO_ARBITER"
                    : "OPEN_NEGOTIATION",
                  proposedPayeeBps:
                    chainDispute.splitProposalNonce > 0
                      ? Number(chainDispute.proposedPayeeBps)
                      : null,
                  splitProposerAddress:
                    chainDispute.splitProposer !==
                    "0x0000000000000000000000000000000000000000"
                      ? chainDispute.splitProposer.toLowerCase()
                      : null,
                  splitProposalNonce: Number(chainDispute.splitProposalNonce),
                  escalatedAt:
                    Number(chainDispute.escalatedAt) > 0
                      ? new Date(Number(chainDispute.escalatedAt) * 1000)
                      : null,
                  updatedAt: now,
                },
              });
          }
        }

        const mappedEscrowStatus: EscrowStatus = anyDisputed
          ? "DISPUTED"
          : (SOLIDITY_ESCROW_STATUS_MAP[Number(chainEscrow.status)] ??
            escrow.status);

        await tx
          .update(escrowContracts)
          .set({
            status: mappedEscrowStatus,
            fundedAmountUnits: chainEscrow.fundedAmount.toString(),
            releasedAmountUnits: chainEscrow.releasedAmount.toString(),
            refundedAmountUnits: chainEscrow.refundedAmount.toString(),
            arbiterAddress: chainEscrow.arbiter.toLowerCase(),
            platformFeeBps: Number(chainEscrow.platformFeeBps),
            arbiterFeeBps: Number(chainEscrow.arbiterFeeBps),
            updatedAt: now,
          })
          .where(eq(escrowContracts.id, escrow.id));
      }
    );

    return { reconciled: true };
  } catch {
    return { reconciled: false, reason: "RPC_UNAVAILABLE" };
  }
}
