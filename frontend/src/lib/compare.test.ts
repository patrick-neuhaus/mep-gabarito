import { describe, expect, it } from "vitest";
import { compare, iou, matchByPosition, normalizeTag, tagsNearMatch } from "./compare";
import type { BBoxNorm } from "./coords";
import type { Item } from "./parse";

function makeItem(text: string, bbox_2d: BBoxNorm, overrides: Partial<Item> = {}): Item {
  return {
    id: `${text}-${bbox_2d.join("-")}`,
    text,
    type: "rectangular",
    cor: null,
    categoria: null,
    ambiguous: false,
    status: "ia",
    bbox_2d,
    ...overrides,
  };
}

describe("iou", () => {
  it("returns 1 for identical boxes", () => {
    expect(iou([0, 0, 100, 100], [0, 0, 100, 100])).toBe(1);
  });

  it("returns 0 for disjoint boxes", () => {
    expect(iou([0, 0, 100, 100], [200, 200, 300, 300])).toBe(0);
  });

  it("returns the known value for half overlap", () => {
    expect(iou([0, 0, 100, 100], [0, 50, 100, 150])).toBeCloseTo(1 / 3, 6);
  });
});

describe("tag normalization", () => {
  it("normalizes diameter, multiplication sign, casing, separators and spaces", () => {
    expect(normalizeTag("  I-30 X 25 ")).toBe("i30x25");
    expect(normalizeTag("ø15")).toBe("o15");
    expect(normalizeTag("I_30×25")).toBe("i30x25");
  });

  it("detects near matches with normalized text and one edit distance", () => {
    expect(tagsNearMatch("o15", "ø15")).toBe(true);
    expect(tagsNearMatch("I-30X25", "I30X25")).toBe(true);
    expect(tagsNearMatch("o15", "o20")).toBe(false);
  });
});

describe("matchByPosition", () => {
  it("matches overlapped equal text as exact", () => {
    const gab = [makeItem("I-25x25", [100, 100, 200, 200])];
    const ia = [makeItem("I-25x25", [110, 110, 210, 210])];

    const result = matchByPosition(gab, ia);

    expect(result.matched).toHaveLength(1);
    expect(result.matched[0].kind).toBe("exato");
    expect(result.missing).toHaveLength(0);
    expect(result.extra).toHaveLength(0);
  });

  it("marks unmatched gabarito as missing", () => {
    const result = matchByPosition([makeItem("I-25x25", [100, 100, 200, 200])], []);

    expect(result.matched).toHaveLength(0);
    expect(result.missing).toHaveLength(1);
    expect(result.extra).toHaveLength(0);
  });

  it("marks unmatched IA as extra", () => {
    const result = matchByPosition([], [makeItem("I-25x25", [100, 100, 200, 200])]);

    expect(result.matched).toHaveLength(0);
    expect(result.missing).toHaveLength(0);
    expect(result.extra).toHaveLength(1);
  });

  it("matches same-tag boxes that are only partially offset (IoU ~0.22)", () => {
    // Mesma tag, caixa deslocada (gabarito à mão vs IA): IoU ~0.22, abaixo do antigo 0.3.
    const gab = [makeItem("o15", [0, 0, 100, 100])];
    const ia = [makeItem("o15", [40, 40, 140, 140])];

    const result = matchByPosition(gab, ia);

    expect(result.matched).toHaveLength(1);
    expect(result.matched[0].kind).toBe("exato");
    expect(result.missing).toHaveLength(0);
    expect(result.extra).toHaveLength(0);
  });

  it("prefers the same-tag pair over a different-tag box with higher overlap", () => {
    const gab = [makeItem("o15", [0, 0, 100, 100])];
    const ia = [
      makeItem("I-30x25", [10, 10, 110, 110]), // overlap maior (~0.68) mas tag diferente
      makeItem("o15", [50, 0, 150, 100]), // overlap menor (~0.33) e mesma tag
    ];

    const result = matchByPosition(gab, ia);

    expect(result.matched).toHaveLength(1);
    expect(result.matched[0].ia.text).toBe("o15");
    expect(result.matched[0].kind).toBe("exato");
    expect(result.extra).toHaveLength(1);
    expect(result.extra[0].text).toBe("I-30x25");
  });
});

describe("compare", () => {
  it("builds summary for a mixed scenario", () => {
    const gab = [
      makeItem("I-25x25", [0, 0, 100, 100]),
      makeItem("ø15", [200, 200, 300, 300]),
      makeItem("FALTANDO", [500, 500, 600, 600]),
    ];
    const ia = [
      makeItem("I-25x25", [0, 0, 100, 100]),
      makeItem("o15", [200, 200, 300, 300]),
      makeItem("SOBRANDO", [700, 700, 800, 800]),
    ];

    const result = compare(gab, ia);

    expect(result.summary).toMatchObject({
      gabTotal: 3,
      iaTotal: 3,
      matchedExato: 1,
      matchedNomenclatura: 1,
      matchedDivergente: 0,
      missing: 1,
      extra: 1,
      pctAcerto: 1 / 3,
    });
    expect(result.byTag.find((tag) => tag.tag === "I-25x25")).toMatchObject({
      gabCount: 1,
      iaCount: 1,
      delta: 0,
    });
    expect(result.byTag.find((tag) => tag.tag === "SOBRANDO")).toMatchObject({
      gabCount: 0,
      iaCount: 1,
      delta: 1,
    });
  });
});
