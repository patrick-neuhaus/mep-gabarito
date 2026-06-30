import type { EditorState } from "../features/editor/state";
import type { Item } from "../lib/parse";
import type { PairRecord } from "../lib/pairStore";

// nginx (prod) faz proxy /api -> api:8000; vite (dev) idem via server.proxy.
const API_BASE = "/api";

export interface GabaritoExport {
  image: string;
  image_width: number;
  image_height: number;
  model_id: string | null;
  count: number;
  closed_at: string;
  result: Item[];
}

/** JSON de download — mesmo shape do output da IA, drop-in comparável (SPEC §Export). */
export function buildExport(state: EditorState, closedAt: string): GabaritoExport {
  if (state.image === null) {
    throw new Error("sem imagem carregada");
  }
  return {
    image: state.image.name,
    image_width: state.image.width,
    image_height: state.image.height,
    model_id: null,
    count: state.items.length,
    closed_at: closedAt,
    result: state.items,
  };
}

/** JSON de download a partir de um PairRecord da galeria (mesmo shape do output da IA). */
export function buildExportFromPair(record: PairRecord, closedAt: string): GabaritoExport {
  return {
    image: record.imageName,
    image_width: record.width,
    image_height: record.height,
    model_id: null,
    count: record.items.length,
    closed_at: closedAt,
    result: record.items,
  };
}

/** Persiste o gabarito no backend. Retorna { id }. Lança em !ok com o detalhe do 422. */
export async function postGabarito(state: EditorState): Promise<{ id: string }> {
  if (state.image === null) {
    throw new Error("sem imagem carregada");
  }
  const res = await fetch(`${API_BASE}/gabaritos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      image_name: state.image.name,
      image_width: state.image.width,
      image_height: state.image.height,
      model_id: null,
      source_items: state.source_items,
      edited_items: state.items,
    }),
  });
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { detail?: unknown };
      detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? "");
    } catch {
      detail = res.statusText;
    }
    throw new Error(`POST /gabaritos ${res.status}: ${detail}`);
  }
  return (await res.json()) as { id: string };
}

export function exportFilename(imageName: string): string {
  return `${imageName.replace(/\.[^.]+$/, "")}_gabarito.json`;
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

// --- ZIP store-only (sem dep): empacota arquivos de texto num único download ---
// Download único evita o bloqueio do Chrome a múltiplos downloads.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = (CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  return (c ^ 0xffffffff) >>> 0;
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

const u16 = (v: number) => new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
const u32 = (v: number) => new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);

export function buildZip(files: { name: string; text: string }[]): Blob {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const data = enc.encode(f.text);
    const crc = crc32(data);
    const size = data.length;

    const local = concatBytes([
      u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(crc), u32(size), u32(size), u16(nameBytes.length), u16(0),
      nameBytes, data,
    ]);
    locals.push(local);

    const central = concatBytes([
      u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(crc), u32(size), u32(size), u16(nameBytes.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(offset), nameBytes,
    ]);
    centrals.push(central);
    offset += local.length;
  }

  const centralBytes = concatBytes(centrals);
  const eocd = concatBytes([
    u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(centralBytes.length), u32(offset), u16(0),
  ]);

  return new Blob([concatBytes(locals), centralBytes, eocd], { type: "application/zip" });
}

export function downloadZip(filename: string, files: { name: string; text: string }[]): void {
  const url = URL.createObjectURL(buildZip(files));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
