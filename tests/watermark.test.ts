import { describe, expect, it, vi } from "vitest";
import { sha256Hex } from "@/lib/crypto";
import {
  WATERMARK_TEXT,
  computeProofOfAuthorship,
  computeWatermarkLayout,
  createWatermarkedPreview,
  scaleDimensions,
  sha256HexWebCrypto,
  validatePreviewImageFile,
  type CanvasLike,
  type CanvasLikeContext2D,
} from "@/lib/watermark";

function createMockCanvasEnvironment() {
  const operations: Array<{ op: string; args: unknown[] }> = [];

  const mockCtx: CanvasLikeContext2D = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    drawImage: (...args) => operations.push({ op: "drawImage", args }),
    save: () => operations.push({ op: "save", args: [] }),
    restore: () => operations.push({ op: "restore", args: [] }),
    translate: (x, y) => operations.push({ op: "translate", args: [x, y] }),
    rotate: (angle) => operations.push({ op: "rotate", args: [angle] }),
    fillRect: (...args) => operations.push({ op: "fillRect", args }),
    fillText: (...args) => operations.push({ op: "fillText", args }),
    strokeText: (...args) => operations.push({ op: "strokeText", args }),
  };

  const payload = "mock-watermarked-jpeg-bytes";
  const base64 = Buffer.from(payload, "utf8").toString("base64");
  const mockDataUrl = `data:image/jpeg;base64,${base64}`;

  const createCanvas = (width: number, height: number): CanvasLike => ({
    width,
    height,
    getContext: () => mockCtx,
    toDataURL: () => mockDataUrl,
    toBlob: (cb) => cb(new Blob([payload], { type: "image/jpeg" })),
  });

  return { operations, mockDataUrl, createCanvas };
}

describe("watermark helper & WebCrypto SHA-256", () => {
  it("computes SHA-256 hex matching Node crypto sha256Hex", async () => {
    const input = "hira-preview-test-payload";
    const webDigest = await sha256HexWebCrypto(input);
    const nodeDigest = sha256Hex(input);
    expect(webDigest).toBe(nodeDigest);
    expect(webDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("computes deterministic proof-of-authorship SHA-256", async () => {
    const proofA = await computeProofOfAuthorship({
      opportunityId: "opp_123",
      previewSha256OrUrl: "abc123",
      masterUrl: "https://drive.google.com/file/d/1/view",
      timestampIso: "2026-12-23T10:00:00.000Z",
    });
    const proofB = await computeProofOfAuthorship({
      opportunityId: "opp_123",
      previewSha256OrUrl: "abc123",
      masterUrl: "https://drive.google.com/file/d/1/view",
      timestampIso: "2026-12-23T10:00:00.000Z",
    });
    const proofC = await computeProofOfAuthorship({
      opportunityId: "opp_123",
      previewSha256OrUrl: "abc123",
      masterUrl: "https://drive.google.com/file/d/2/view",
      timestampIso: "2026-12-23T10:00:00.000Z",
    });

    expect(proofA).toBe(proofB);
    expect(proofA).not.toBe(proofC);
    expect(proofA).toMatch(/^[0-9a-f]{64}$/);
  });

  it("scales oversized image dimensions proportionally within maxDimension", () => {
    expect(scaleDimensions(800, 600, 1280)).toEqual({ width: 800, height: 600 });
    expect(scaleDimensions(2560, 1280, 1280)).toEqual({ width: 1280, height: 640 });
    expect(scaleDimensions(1000, 2000, 1000)).toEqual({ width: 500, height: 1000 });
    expect(() => scaleDimensions(0, 500)).toThrow();
  });

  it("computes diagonal tiled watermark layout across the full canvas", () => {
    const layout = computeWatermarkLayout(1200, 800);
    expect(layout.angleRad).toBeLessThan(0);
    expect(layout.fontSize).toBeGreaterThanOrEqual(16);
    expect(layout.stamps.length).toBeGreaterThan(4);
    expect(layout.stamps.every((s) => s.text === WATERMARK_TEXT)).toBe(true);
  });

  it("rejects empty, oversized, or unsupported preview files", () => {
    expect(() => validatePreviewImageFile(new Blob([], { type: "image/png" }))).toThrow(
      /empty/i
    );
    expect(() =>
      validatePreviewImageFile(new Blob(["abc"], { type: "application/pdf" }))
    ).toThrow(/unsupported image format/i);

    const oversized = { size: 16 * 1024 * 1024, type: "image/png" } as Blob;
    expect(() => validatePreviewImageFile(oversized)).toThrow(/15 MB/i);
  });

  it("stamps diagonal HIRA PREVIEW • UNPAID watermark < 1s and returns Blob, DataURL & SHA-256", async () => {
    const { operations, mockDataUrl, createCanvas } = createMockCanvasEnvironment();
    const cleanup = vi.fn();

    const sourceBlob = new Blob(["raw-png-content"], { type: "image/png" });
    const result = await createWatermarkedPreview(sourceBlob, {
      createCanvas,
      loadImage: async () => ({
        image: { mock: true },
        width: 2000,
        height: 1000,
        cleanup,
      }),
    });

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(result.width).toBe(1280);
    expect(result.height).toBe(640);
    expect(result.dataUrl).toBe(mockDataUrl);
    expect(result.blob.size).toBeGreaterThan(0);
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.durationMs).toBeLessThan(1000);

    const fillTexts = operations.filter((o) => o.op === "fillText");
    const strokeTexts = operations.filter((o) => o.op === "strokeText");
    const rotations = operations.filter((o) => o.op === "rotate");

    expect(fillTexts.length).toBeGreaterThan(2);
    expect(strokeTexts.length).toBeGreaterThan(1);
    expect(rotations.length).toBeGreaterThan(1);
    expect(fillTexts.every((o) => o.args[0] === WATERMARK_TEXT)).toBe(true);
  });
});
