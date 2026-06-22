import type { BBoxNorm } from "./coords";

export type ItemType = "rectangular" | "circular";
export type ItemStatus = "ia" | "confirmado" | "corrigido" | "novo";

export interface Item {
  id: string;
  text: string;
  type: ItemType;
  cor: string | null;
  categoria: string | null;
  ambiguous: boolean;
  status: ItemStatus;
  bbox_2d: BBoxNorm;
}

export interface IgnoredItem {
  index: number;
  reason: string;
  item: unknown;
}

const BBOX_KEYS = ["bbox_2d", "box_2d", "tag_bbox_2d", "duct_bbox_2d", "bbox"] as const;
const VALID_TYPES = new Set<ItemType>(["rectangular", "circular"]);
const VALID_STATUSES = new Set<ItemStatus>(["ia", "confirmado", "corrigido", "novo"]);

export function parseItems(data: unknown): [Item[], IgnoredItem[]] {
  const rawItems = extractItems(data);
  const validItems: Item[] = [];
  const ignored: IgnoredItem[] = [];

  rawItems.forEach((rawItem, index) => {
    if (!isRecord(rawItem)) {
      ignored.push({ index, reason: "item_not_object", item: rawItem });
      return;
    }

    const [bbox, reason] = normalizeBBox(extractBBox(rawItem));
    if (bbox === null) {
      ignored.push({ index, reason, item: rawItem });
      return;
    }

    validItems.push({
      id: isNonEmptyString(rawItem.id) ? rawItem.id : randomId(),
      text: typeof rawItem.text === "string" ? rawItem.text : "",
      type: isItemType(rawItem.type) ? rawItem.type : "rectangular",
      cor: typeof rawItem.cor === "string" ? rawItem.cor : null,
      categoria: typeof rawItem.categoria === "string" ? rawItem.categoria : null,
      ambiguous: typeof rawItem.ambiguous === "boolean" ? rawItem.ambiguous : false,
      status: isItemStatus(rawItem.status) ? rawItem.status : "ia",
      bbox_2d: bbox,
    });
  });

  return [validItems, ignored];
}

function extractItems(data: unknown): unknown[] {
  if (Array.isArray(data)) {
    return data;
  }

  if (isRecord(data)) {
    for (const key of ["result", "items", "results", "segments"]) {
      const value = data[key];
      if (Array.isArray(value)) {
        return value;
      }
    }
  }

  return [];
}

function extractBBox(item: Record<string, unknown>): unknown {
  for (const key of BBOX_KEYS) {
    if (key in item) {
      return item[key];
    }
  }
  return null;
}

function normalizeBBox(value: unknown): [BBoxNorm | null, string] {
  if (!Array.isArray(value) || value.length !== 4) {
    return [null, "bbox_not_four_numbers"];
  }

  if (!value.every(isNumber)) {
    return [null, "bbox_not_four_numbers"];
  }

  const bbox = value.map((part) => part) as BBoxNorm;
  const [yMin, xMin, yMax, xMax] = bbox;

  if (!bbox.every((part) => part >= 0 && part <= 1000)) {
    return [null, "bbox_out_of_range"];
  }
  if (yMax <= yMin) {
    return [null, "bbox_invalid_y_order"];
  }
  if (xMax <= xMin) {
    return [null, "bbox_invalid_x_order"];
  }

  return [bbox, ""];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isItemType(value: unknown): value is ItemType {
  return typeof value === "string" && VALID_TYPES.has(value as ItemType);
}

function isItemStatus(value: unknown): value is ItemStatus {
  return typeof value === "string" && VALID_STATUSES.has(value as ItemStatus);
}

function randomId(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    const nibble = char === "x" ? value : (value & 0x3) | 0x8;
    return nibble.toString(16);
  });
}
