import { describe, expect, it } from "vitest";
import { computeBentoSpans } from "@/lib/bento-layout";

function assertEveryRowSumsTo12(spans: readonly number[]) {
  let rowSum = 0;
  for (const span of spans) {
    rowSum += span;
    expect(rowSum).toBeLessThanOrEqual(12);
    if (rowSum === 12) {
      rowSum = 0;
    }
  }
  expect(rowSum).toBe(0);
}

describe("computeBentoSpans", () => {
  it("returns empty array for empty feed", () => {
    expect(computeBentoSpans([])).toEqual([]);
  });

  it("closes every desktop (lg) and tablet (md) row to 12 columns for any mixed feed size 1..24", () => {
    const patterns: Array<(idx: number) => boolean> = [
      () => false,
      () => true,
      (idx) => idx % 2 === 0,
      (idx) => idx % 3 === 0,
      (idx) => idx === 0 || idx === 4 || idx === 7,
      (idx) => idx === 2 || idx === 5,
    ];

    for (let n = 1; n <= 24; n += 1) {
      for (const pattern of patterns) {
        const items = Array.from({ length: n }, (_, idx) => ({
          preferWide: pattern(idx),
        }));
        const result = computeBentoSpans(items);
        expect(result).toHaveLength(n);
        assertEveryRowSumsTo12(result.map((r) => r.lgSpan));
        assertEveryRowSumsTo12(result.map((r) => r.mdSpan));

        if (n >= 2) {
          // Desktop should never leave a single full-width orphan card when n >= 2
          expect(result.every((r) => r.lgSpan !== 12)).toBe(true);
        }
      }
    }
  });

  it("preserves 6-column hero span for bounties when feed has 5+ items", () => {
    const items = [
      { preferWide: true },
      { preferWide: false },
      { preferWide: false },
      { preferWide: false },
      { preferWide: false },
    ];
    const result = computeBentoSpans(items);
    expect(result.map((r) => r.lgSpan)).toEqual([6, 6, 4, 4, 4]);
    expect(result.map((r) => r.mdSpan)).toEqual([6, 6, 6, 6, 12]);
  });
});
