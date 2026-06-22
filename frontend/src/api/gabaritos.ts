import type { EditorState } from "../features/editor/state";
import type { Item } from "../lib/parse";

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
