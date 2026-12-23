export interface BentoItemInput {
  readonly preferWide: boolean;
}

export interface BentoItemSpan {
  readonly mdSpan: 6 | 12;
  readonly lgSpan: 4 | 6 | 12;
}

/**
 * Assigns 12-column grid spans so every row on desktop (`lg`) and tablet (`md`)
 * closes cleanly to 12 columns with zero orphan gaps.
 *
 * Desktop (`lg`) rows use `[6, 6]`, `[4, 4, 4]`, or `[12]` (only when `n === 1`).
 * Tablet (`md`) rows use `[6, 6]` pairs, with the final card spanning `12` when `n` is odd.
 */
export function computeBentoSpans(
  items: readonly BentoItemInput[]
): BentoItemSpan[] {
  const n = items.length;
  if (n === 0) return [];

  const lgSpans: Array<4 | 6 | 12> = new Array(n);
  let i = 0;

  while (i < n) {
    const rem = n - i;

    if (rem === 1) {
      lgSpans[i] = 12;
      i += 1;
    } else if (rem === 2) {
      lgSpans[i] = 6;
      lgSpans[i + 1] = 6;
      i += 2;
    } else if (rem === 3) {
      lgSpans[i] = 4;
      lgSpans[i + 1] = 4;
      lgSpans[i + 2] = 4;
      i += 3;
    } else if (rem === 4) {
      lgSpans[i] = 6;
      lgSpans[i + 1] = 6;
      i += 2;
    } else {
      const firstWide = items[i]?.preferWide ?? false;
      const secondWide = items[i + 1]?.preferWide ?? false;
      const thirdWide = items[i + 2]?.preferWide ?? false;

      if (firstWide || secondWide || thirdWide) {
        lgSpans[i] = 6;
        lgSpans[i + 1] = 6;
        i += 2;
      } else {
        lgSpans[i] = 4;
        lgSpans[i + 1] = 4;
        lgSpans[i + 2] = 4;
        i += 3;
      }
    }
  }

  return lgSpans.map((lgSpan, index) => ({
    mdSpan: n % 2 === 1 && index === n - 1 ? 12 : 6,
    lgSpan,
  }));
}
