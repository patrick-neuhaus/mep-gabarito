import type { BBoxNorm } from "./coords";
import type { Item } from "./parse";

export type MatchKind = "exato" | "nomenclatura" | "divergente";

export interface MatchedPair {
  gab: Item;
  ia: Item;
  iou: number;
  kind: MatchKind;
  textEqual: boolean;
  typeEqual: boolean;
  corEqual: boolean;
}

export interface TagCount {
  tag: string;
  gabCount: number;
  iaCount: number;
  delta: number;
}

export interface CompareSummary {
  gabTotal: number;
  iaTotal: number;
  matchedExato: number;
  matchedNomenclatura: number;
  matchedDivergente: number;
  missing: number;
  extra: number;
  pctAcerto: number;
}

export interface CompareResult {
  matched: MatchedPair[];
  missing: Item[];
  extra: Item[];
  byTag: TagCount[];
  summary: CompareSummary;
}

interface CandidatePair {
  gabIndex: number;
  iaIndex: number;
  iou: number;
  sameText: boolean;
}

interface TagBucket {
  gabCount: number;
  iaCount: number;
  displayCounts: Map<string, number>;
}

export function iou(a: BBoxNorm, b: BBoxNorm): number {
  const areaA = bboxArea(a);
  const areaB = bboxArea(b);
  if (areaA <= 0 || areaB <= 0) {
    return 0;
  }

  const yMin = Math.max(a[0], b[0]);
  const xMin = Math.max(a[1], b[1]);
  const yMax = Math.min(a[2], b[2]);
  const xMax = Math.min(a[3], b[3]);
  const height = yMax - yMin;
  const width = xMax - xMin;
  if (height <= 0 || width <= 0) {
    return 0;
  }

  const intersection = height * width;
  const union = areaA + areaB - intersection;
  return union <= 0 ? 0 : intersection / union;
}

export function normalizeTag(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/ø/g, "o")
    .replace(/×/g, "x")
    .replace(/\s+/g, " ")
    .replace(/[-_\s]+/g, "");
}

export function tagsNearMatch(a: string, b: string): boolean {
  const normalizedA = normalizeTag(a);
  const normalizedB = normalizeTag(b);
  return normalizedA === normalizedB || levenshtein(normalizedA, normalizedB) <= 1;
}

export function matchByPosition(
  gab: Item[],
  ia: Item[],
  iouThreshold = 0.1,
): { matched: MatchedPair[]; missing: Item[]; extra: Item[] } {
  const candidates: CandidatePair[] = [];

  gab.forEach((gabItem, gabIndex) => {
    ia.forEach((iaItem, iaIndex) => {
      const overlap = iou(gabItem.bbox_2d, iaItem.bbox_2d);
      if (overlap >= iouThreshold) {
        const sameText = normalizeTag(gabItem.text) === normalizeTag(iaItem.text);
        candidates.push({ gabIndex, iaIndex, iou: overlap, sameText });
      }
    });
  });

  // Posição é o portão (IoU >= threshold). Entre candidatos, prefere a MESMA tag:
  // caixas da mesma tag ficam levemente deslocadas (gabarito corrigido à mão vs IA),
  // então o texto desambigua antes do IoU bruto evitar casar tag errada por sobreposição maior.
  candidates.sort((a, b) => {
    if (a.sameText !== b.sameText) return a.sameText ? -1 : 1;
    if (b.iou !== a.iou) return b.iou - a.iou;
    if (a.gabIndex !== b.gabIndex) return a.gabIndex - b.gabIndex;
    return a.iaIndex - b.iaIndex;
  });

  const usedGab = new Set<number>();
  const usedIa = new Set<number>();
  const matched: MatchedPair[] = [];

  for (const candidate of candidates) {
    if (usedGab.has(candidate.gabIndex) || usedIa.has(candidate.iaIndex)) {
      continue;
    }
    usedGab.add(candidate.gabIndex);
    usedIa.add(candidate.iaIndex);
    matched.push(buildMatchedPair(gab[candidate.gabIndex], ia[candidate.iaIndex], candidate.iou));
  }

  return {
    matched,
    missing: gab.filter((_, index) => !usedGab.has(index)),
    extra: ia.filter((_, index) => !usedIa.has(index)),
  };
}

export function compare(gab: Item[], ia: Item[], iouThreshold = 0.1): CompareResult {
  const positioned = matchByPosition(gab, ia, iouThreshold);
  const summary: CompareSummary = {
    gabTotal: gab.length,
    iaTotal: ia.length,
    matchedExato: positioned.matched.filter((pair) => pair.kind === "exato").length,
    matchedNomenclatura: positioned.matched.filter((pair) => pair.kind === "nomenclatura").length,
    matchedDivergente: positioned.matched.filter((pair) => pair.kind === "divergente").length,
    missing: positioned.missing.length,
    extra: positioned.extra.length,
    pctAcerto: 0,
  };
  summary.pctAcerto = summary.gabTotal === 0 ? 0 : summary.matchedExato / summary.gabTotal;

  return {
    ...positioned,
    byTag: countByTag(gab, ia),
    summary,
  };
}

function buildMatchedPair(gab: Item, ia: Item, overlap: number): MatchedPair {
  const textEqual = gab.text.trim() === ia.text.trim();
  const kind: MatchKind = textEqual ? "exato" : tagsNearMatch(gab.text, ia.text) ? "nomenclatura" : "divergente";
  return {
    gab,
    ia,
    iou: overlap,
    kind,
    textEqual,
    typeEqual: gab.type === ia.type,
    corEqual: (gab.cor ?? "") === (ia.cor ?? ""),
  };
}

function countByTag(gab: Item[], ia: Item[]): TagCount[] {
  const buckets = new Map<string, TagBucket>();

  for (const item of gab) {
    addToBucket(buckets, item.text, "gab");
  }
  for (const item of ia) {
    addToBucket(buckets, item.text, "ia");
  }

  return Array.from(buckets.entries())
    .map(([normalized, bucket]) => ({
      tag: mostCommonDisplay(bucket, normalized),
      gabCount: bucket.gabCount,
      iaCount: bucket.iaCount,
      delta: bucket.iaCount - bucket.gabCount,
    }))
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

function addToBucket(buckets: Map<string, TagBucket>, text: string, side: "gab" | "ia"): void {
  const normalized = normalizeTag(text);
  const display = text.trim() === "" ? "(sem texto)" : text.trim();
  const bucket = buckets.get(normalized) ?? { gabCount: 0, iaCount: 0, displayCounts: new Map<string, number>() };

  if (side === "gab") {
    bucket.gabCount += 1;
  } else {
    bucket.iaCount += 1;
  }
  bucket.displayCounts.set(display, (bucket.displayCounts.get(display) ?? 0) + 1);
  buckets.set(normalized, bucket);
}

function mostCommonDisplay(bucket: TagBucket, fallback: string): string {
  let best = "";
  let bestCount = -1;

  for (const [display, count] of bucket.displayCounts.entries()) {
    if (count > bestCount || (count === bestCount && display.localeCompare(best) < 0)) {
      best = display;
      bestCount = count;
    }
  }

  if (best !== "") {
    return best;
  }
  return fallback === "" ? "(sem texto)" : fallback;
}

function bboxArea(bbox: BBoxNorm): number {
  return Math.max(0, bbox[2] - bbox[0]) * Math.max(0, bbox[3] - bbox[1]);
}

function levenshtein(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (a.length === 0) {
    return b.length;
  }
  if (b.length === 0) {
    return a.length;
  }

  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  const current = Array.from({ length: b.length + 1 }, () => 0);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + substitutionCost,
      );
    }
    for (let j = 0; j <= b.length; j += 1) {
      previous[j] = current[j];
    }
  }

  return previous[b.length];
}
