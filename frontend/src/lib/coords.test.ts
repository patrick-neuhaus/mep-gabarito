import { describe, expect, it } from "vitest";
import { normToPx, pxToNorm, type BBoxNorm, type PixelBox } from "./coords";
import { parseItems } from "./parse";

const W = 1900;
const H = 839;
const TOLERANCE = 0.6;

const GOLDEN_CASES: Array<[string, BBoxNorm, PixelBox]> = [
  ["I-25x25", [388, 252, 417, 301], [478.8, 325.5, 571.9, 349.9]],
  ["o15", [320, 161, 388, 175], [305.9, 268.5, 332.5, 325.5]],
];

function expectCloseArray(actual: readonly number[], expected: readonly number[], tolerance: number): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((actualValue, index) => {
    expect(actualValue).toBeCloseTo(expected[index], precisionForTolerance(tolerance));
    expect(Math.abs(actualValue - expected[index])).toBeLessThanOrEqual(tolerance);
  });
}

function precisionForTolerance(tolerance: number): number {
  return tolerance < 0.01 ? 3 : 0;
}

describe("coords", () => {
  it("matches normToPx golden cases", () => {
    GOLDEN_CASES.forEach(([, bbox, expectedPx]) => {
      expectCloseArray(normToPx(bbox, W, H), expectedPx, TOLERANCE);
    });
  });

  it("round-trips norm to px to norm within tolerance", () => {
    GOLDEN_CASES.forEach(([, bbox]) => {
      const [x0, y0, x1, y1] = normToPx(bbox, W, H);
      expectCloseArray(pxToNorm(x0, y0, x1, y1, W, H), bbox, 0.5);
    });
  });
});

describe("parseItems", () => {
  it("accepts result items with and without cor", () => {
    const [items, ignored] = parseItems({
      result: [
        { text: "I-25x25", bbox_2d: [388, 252, 417, 301], cor: "blue" },
        { text: "o15", box_2d: [320, 161, 388, 175] },
      ],
    });

    expect(ignored).toEqual([]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      text: "I-25x25",
      cor: "blue",
      bbox_2d: [388, 252, 417, 301],
      type: "rectangular",
      categoria: null,
      ambiguous: false,
      status: "ia",
    });
    expect(items[0].id).not.toBe("");
    expect(items[1]).toMatchObject({
      text: "o15",
      cor: null,
      bbox_2d: [320, 161, 388, 175],
    });
  });

  it("rejects out-of-range bbox into ignored items", () => {
    const [items, ignored] = parseItems({
      result: [
        { text: "bad", bbox_2d: [0, 10, 1001, 20] },
        { text: "ok", bbox_2d: [0, 10, 100, 20] },
      ],
    });

    expect(items).toHaveLength(1);
    expect(items[0].text).toBe("ok");
    expect(ignored).toHaveLength(1);
    expect(ignored[0]).toMatchObject({ index: 0, reason: "bbox_out_of_range" });
  });
});
