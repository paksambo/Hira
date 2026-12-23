export const WATERMARK_TEXT = "HIRA PREVIEW • UNPAID";
export const MAX_PREVIEW_INPUT_BYTES = 15 * 1024 * 1024;
export const DEFAULT_MAX_PREVIEW_DIMENSION = 1280;
export const TARGET_MAX_PREVIEW_BYTES = 950 * 1024;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);

export interface WatermarkStampSpec {
  readonly x: number;
  readonly y: number;
  readonly angleRad: number;
  readonly fontSize: number;
  readonly text: string;
}

export interface WatermarkLayout {
  readonly width: number;
  readonly height: number;
  readonly fontSize: number;
  readonly angleRad: number;
  readonly stamps: readonly WatermarkStampSpec[];
}

export interface WatermarkedPreviewResult {
  readonly blob: Blob;
  readonly dataUrl: string;
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly durationMs: number;
}

export interface CanvasLikeContext2D {
  drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  globalAlpha: number;
}

export interface CanvasLike {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasLikeContext2D | null;
  toDataURL(type?: string, quality?: number): string;
  toBlob?(callback: (blob: Blob | null) => void, type?: string, quality?: number): void;
}

export interface WatermarkOptions {
  readonly watermarkText?: string;
  readonly maxDimension?: number;
  readonly quality?: number;
  readonly createCanvas?: (width: number, height: number) => CanvasLike;
  readonly loadImage?: (
    blob: Blob
  ) => Promise<{ image: unknown; width: number; height: number; cleanup?: () => void }>;
}

function getWebCryptoSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto subtle API is unavailable in this environment.");
  }
  return subtle;
}

export async function sha256HexWebCrypto(
  input: string | Uint8Array | ArrayBuffer
): Promise<string> {
  const subtle = getWebCryptoSubtle();
  let bytes: Uint8Array;
  if (typeof input === "string") {
    bytes = new TextEncoder().encode(input);
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else {
    bytes = input;
  }

  // Copy into a plain ArrayBuffer so TypeScript strict BufferSource checks pass across Node/DOM libs.
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);

  const digest = await subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function computeProofOfAuthorship(params: {
  readonly opportunityId: string;
  readonly previewSha256OrUrl: string;
  readonly masterUrl: string;
  readonly timestampIso: string;
}): Promise<string> {
  const canonical = [
    "hira-proof-v1",
    params.opportunityId.trim(),
    params.previewSha256OrUrl.trim(),
    params.masterUrl.trim(),
    params.timestampIso.trim(),
  ].join("|");
  return sha256HexWebCrypto(canonical);
}

export function scaleDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDimension = DEFAULT_MAX_PREVIEW_DIMENSION
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) {
    throw new Error("Image dimensions must be positive.");
  }
  if (srcWidth <= maxDimension && srcHeight <= maxDimension) {
    return { width: Math.round(srcWidth), height: Math.round(srcHeight) };
  }
  const ratio = Math.min(maxDimension / srcWidth, maxDimension / srcHeight);
  return {
    width: Math.max(1, Math.round(srcWidth * ratio)),
    height: Math.max(1, Math.round(srcHeight * ratio)),
  };
}

export function computeWatermarkLayout(
  width: number,
  height: number,
  text = WATERMARK_TEXT
): WatermarkLayout {
  if (width <= 0 || height <= 0) {
    throw new Error("Canvas dimensions must be positive.");
  }
  const minEdge = Math.min(width, height);
  const fontSize = Math.max(16, Math.min(34, Math.round(minEdge * 0.045)));
  const angleRad = -Math.PI / 6; // -30 deg diagonal stamp
  const stepX = Math.max(220, Math.round(fontSize * 13));
  const stepY = Math.max(130, Math.round(fontSize * 6.5));

  const stamps: WatermarkStampSpec[] = [];
  for (let y = -height * 0.25; y <= height * 1.25; y += stepY) {
    const rowIndex = Math.round(y / stepY);
    const xOffset = (Math.abs(rowIndex) % 2) * (stepX / 2);
    for (let x = -width * 0.25; x <= width * 1.25; x += stepX) {
      stamps.push({
        x: Math.round(x + xOffset),
        y: Math.round(y),
        angleRad,
        fontSize,
        text,
      });
    }
  }

  return { width, height, fontSize, angleRad, stamps };
}

export function validatePreviewImageFile(file: File | Blob): void {
  if (file.size === 0) {
    throw new Error("Selected image file is empty.");
  }
  if (file.size > MAX_PREVIEW_INPUT_BYTES) {
    throw new Error("Image file exceeds the 15 MB upload limit.");
  }
  if (file.type && !ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new Error(
      "Unsupported image format. Please upload a PNG, JPG, WebP, or GIF."
    );
  }
}

async function defaultLoadImage(
  blob: Blob
): Promise<{ image: unknown; width: number; height: number; cleanup?: () => void }> {
  if (typeof URL === "undefined" || typeof Image === "undefined") {
    throw new Error("Browser image decoding is not available.");
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Could not decode image file."));
      element.src = objectUrl;
    });
    return {
      image: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function defaultCreateCanvas(width: number, height: number): CanvasLike {
  if (typeof document === "undefined") {
    throw new Error("HTML5 Canvas is only available in a browser environment.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const [header, base64] = dataUrl.split(",");
  if (!base64) {
    throw new Error("Invalid canvas data URL.");
  }
  const mimeMatch = header?.match(/data:([^;]+)/);
  const mimeType = mimeMatch?.[1] ?? fallbackMime;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function exportCanvas(
  canvas: CanvasLike,
  mimeType: string,
  quality: number
): Promise<{ blob: Blob; dataUrl: string }> {
  const dataUrl = canvas.toDataURL(mimeType, quality);
  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob?.((result) => resolve(result), mimeType, quality);
    });
    if (blob) {
      return { blob, dataUrl };
    }
  }
  return { blob: dataUrlToBlob(dataUrl, mimeType), dataUrl };
}

export async function createWatermarkedPreview(
  file: File | Blob,
  options: WatermarkOptions = {}
): Promise<WatermarkedPreviewResult> {
  validatePreviewImageFile(file);
  const startedAt =
    typeof performance !== "undefined" ? performance.now() : Date.now();

  const watermarkText = options.watermarkText ?? WATERMARK_TEXT;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_PREVIEW_DIMENSION;
  const initialQuality = options.quality ?? 0.84;
  const loadImage = options.loadImage ?? defaultLoadImage;
  const createCanvas = options.createCanvas ?? defaultCreateCanvas;

  const loaded = await loadImage(file);
  try {
    const { width, height } = scaleDimensions(
      loaded.width,
      loaded.height,
      maxDimension
    );
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Failed to initialize 2D canvas context.");
    }

    ctx.drawImage(loaded.image, 0, 0, width, height);

    const layout = computeWatermarkLayout(width, height, watermarkText);
    ctx.font = `700 ${layout.fontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const stamp of layout.stamps) {
      ctx.save();
      ctx.translate(stamp.x, stamp.y);
      ctx.rotate(stamp.angleRad);
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = Math.max(2, Math.round(layout.fontSize * 0.1));
      ctx.strokeStyle = "#09090B";
      ctx.strokeText(stamp.text, 0, 0);
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(stamp.text, 0, 0);
      ctx.restore();
    }

    // Bottom corner protection bar so thumbnail crops retain attribution notice
    ctx.save();
    const badgeHeight = Math.max(26, Math.round(layout.fontSize * 1.4));
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = "#09090B";
    ctx.fillRect(0, height - badgeHeight, width, badgeHeight);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `600 ${Math.max(11, Math.round(layout.fontSize * 0.55))}px "JetBrains Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(watermarkText, width / 2, height - badgeHeight / 2);
    ctx.restore();

    const outputMime = "image/jpeg";
    let exported = await exportCanvas(canvas, outputMime, initialQuality);

    // Step down quality if a high-res image still exceeds the 1 MB lightweight preview target.
    if (exported.blob.size > TARGET_MAX_PREVIEW_BYTES) {
      exported = await exportCanvas(canvas, outputMime, 0.65);
    }

    const arrayBuffer = await exported.blob.arrayBuffer();
    const sha256 = await sha256HexWebCrypto(arrayBuffer);
    const finishedAt =
      typeof performance !== "undefined" ? performance.now() : Date.now();

    return {
      blob: exported.blob,
      dataUrl: exported.dataUrl,
      sha256,
      width,
      height,
      mimeType: exported.blob.type || outputMime,
      sizeBytes: exported.blob.size,
      durationMs: Math.max(1, Math.round(finishedAt - startedAt)),
    };
  } finally {
    loaded.cleanup?.();
  }
}
