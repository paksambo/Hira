import { decodeFunctionData } from "viem";
import { describe, expect, it } from "vitest";
import {
  buildEscrowFinalHandoverAad,
  buildEscrowReviewDeliverableAad,
  decryptHandover,
  encryptHandover,
} from "@/lib/crypto";
import {
  HIRA_ESCROW_LIFI_RECEIVER_ABI,
  HIRA_ESCROW_VAULT_ABI,
} from "@/lib/escrow/abi";
import {
  computeBytes32Hash,
  computeEscrowSpecHash,
  computeOnchainEscrowId,
  encodeAcceptMutualSplitCalldata,
  encodeCreateEscrowCalldata,
  encodeFundMilestonesCalldata,
  encodeLifiDepositCalldata,
  encodeResolveDisputeCalldata,
} from "@/lib/escrow/calldata";

const PAYER = "0x1111111111111111111111111111111111111111";
const PAYEE = "0x2222222222222222222222222222222222222222";
const TOKEN = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const SALT = `0x${"ab".repeat(32)}` as `0x${string}`;

describe("Escrow calldata & cryptographic helpers", () => {
  it("computes deterministic spec hashes and on-chain escrow IDs", () => {
    const specA = computeEscrowSpecHash({
      title: "Frontend Audit",
      description: "Two milestone audit",
      tokenAddress: TOKEN,
      chainId: 8453,
      milestones: [
        { title: "M1", amountUnits: "1000000000" },
        { title: "M2", amountUnits: "2000000000" },
      ],
    });
    const specB = computeEscrowSpecHash({
      title: "Frontend Audit",
      description: "Two milestone audit",
      tokenAddress: TOKEN.toLowerCase(),
      chainId: 8453,
      milestones: [
        { title: "M1", amountUnits: "1000000000" },
        { title: "M2", amountUnits: "2000000000" },
      ],
    });
    expect(specA).toBe(specB);

    const idBase = computeOnchainEscrowId({
      chainId: 8453,
      payerAddress: PAYER,
      payeeAddress: PAYEE,
      salt: SALT,
    });
    const idArb = computeOnchainEscrowId({
      chainId: 42161,
      payerAddress: PAYER,
      payeeAddress: PAYEE,
      salt: SALT,
    });
    expect(idBase).not.toBe(idArb);
  });

  it("encodes and decodes core HiraEscrowVault & LifiReceiver functions accurately", () => {
    const specHash = computeBytes32Hash("spec-1");
    const escrowId = computeOnchainEscrowId({
      chainId: 8453,
      payerAddress: PAYER,
      payeeAddress: PAYEE,
      salt: SALT,
    });

    const createData = encodeCreateEscrowCalldata({
      salt: SALT,
      payeeAddress: PAYEE,
      tokenAddress: TOKEN,
      fundingMode: "UPFRONT_FULL",
      reviewWindowSeconds: 604800,
      disputeResponseWindowSeconds: 432000,
      maxRevisions: 2,
      contractSpecHash: specHash,
      milestoneAmounts: [1_000_000_000n, 2_000_000_000n],
      milestoneDueDates: [0n, 0n],
    });
    const decodedCreate = decodeFunctionData({
      abi: HIRA_ESCROW_VAULT_ABI,
      data: createData,
    });
    expect(decodedCreate.functionName).toBe("createEscrow");
    if (decodedCreate.functionName !== "createEscrow") {
      throw new Error("Expected createEscrow");
    }
    const createParams = decodedCreate.args[0] as {
      fundingMode: number;
      milestoneAmounts: readonly bigint[];
    };
    expect(createParams.fundingMode).toBe(0);
    expect(createParams.milestoneAmounts).toEqual([
      1_000_000_000n,
      2_000_000_000n,
    ]);

    const fundData = encodeFundMilestonesCalldata(escrowId, [0, 1]);
    const decodedFund = decodeFunctionData({
      abi: HIRA_ESCROW_VAULT_ABI,
      data: fundData,
    });
    expect(decodedFund.functionName).toBe("fundMilestones");
    expect(decodedFund.args).toEqual([escrowId, [0, 1]]);

    const acceptSplit = encodeAcceptMutualSplitCalldata(escrowId, 0, 6500, 3);
    const decodedSplit = decodeFunctionData({
      abi: HIRA_ESCROW_VAULT_ABI,
      data: acceptSplit,
    });
    expect(decodedSplit.functionName).toBe("acceptMutualSplit");
    expect(decodedSplit.args).toEqual([escrowId, 0, 6500, 3]);

    const rulingHash = computeBytes32Hash("ruling-notes");
    const resolveData = encodeResolveDisputeCalldata(escrowId, 0, 7000, rulingHash);
    const decodedResolve = decodeFunctionData({
      abi: HIRA_ESCROW_VAULT_ABI,
      data: resolveData,
    });
    expect(decodedResolve.functionName).toBe("resolveDispute");
    expect(decodedResolve.args).toEqual([escrowId, 0, 7000, rulingHash]);

    const bridgeData = encodeLifiDepositCalldata({
      escrowId,
      milestoneIndexes: [0],
      tokenAddress: TOKEN,
      bridgedAmountUnits: 1_000_000_000n,
      refundRecipient: PAYER,
    });
    const decodedBridge = decodeFunctionData({
      abi: HIRA_ESCROW_LIFI_RECEIVER_ABI,
      data: bridgeData,
    });
    expect(decodedBridge.functionName).toBe("depositFromBridge");
    expect(decodedBridge.args[0]).toBe(escrowId);
    expect(decodedBridge.args[3]).toBe(1_000_000_000n);
  });

  it("isolates review deliverable and final handover ciphertexts via strict AAD", () => {
    const keyHex = "11".repeat(32);
    const msId = "ms_escrow_001";
    const reviewAad = buildEscrowReviewDeliverableAad(msId);
    const finalAad = buildEscrowFinalHandoverAad(msId);

    const encReview = encryptHandover(
      JSON.stringify({ url: "https://github.com/org/pr/1" }),
      { keyHex, aad: reviewAad }
    );
    const encFinal = encryptHandover(
      JSON.stringify({ url: "https://drive.google.com/file/d/master" }),
      { keyHex, aad: finalAad }
    );

    expect(
      JSON.parse(decryptHandover(encReview, { keyHex, aad: reviewAad })).url
    ).toBe("https://github.com/org/pr/1");
    expect(
      JSON.parse(decryptHandover(encFinal, { keyHex, aad: finalAad })).url
    ).toBe("https://drive.google.com/file/d/master");

    // Cross-AAD decryption must fail (prevents swapping review ciphertext into final handover)
    expect(() =>
      decryptHandover(encFinal, { keyHex, aad: reviewAad })
    ).toThrow();
  });
});
