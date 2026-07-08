import type { Item } from "../lib/parse";

const API = "/api";
const API_KEY = (import.meta as unknown as { env?: { VITE_API_KEY?: string } }).env?.VITE_API_KEY;

export interface DatasetOut {
  name: string;
  planta: string | null;
  andar: string | null;
  tile_w: number;
  tile_h: number;
  overlap: number;
  tile_count: number;
  ia_count: number;
}

export interface TileSummary {
  row: number;
  col: number;
  image_width: number;
  image_height: number;
  has_gabarito: boolean;
  has_ia: boolean;
  gabarito_count: number;
  ia_count: number;
  status: "vazio" | "pre_marcado" | "revisado" | string;
}

export interface TileDetail {
  row: number;
  col: number;
  image_width: number;
  image_height: number;
  gabarito_items: Item[];
  ia_items: Item[] | null;
}

export interface CreateDatasetBody {
  name: string;
  tile_w: number;
  tile_h: number;
  overlap: number;
  planta?: string;
  andar?: string;
}

export interface UploadTileBody {
  row: number;
  col: number;
  image_width: number;
  image_height: number;
  image_b64: string;
  gabarito_items: Item[];
  ia_items?: Item[];
}

export interface UploadDatasetBody {
  name: string;
  tile_side: number;
  overlap: number;
  image: File;
  legend: File;
}

export interface UploadTilesResult {
  inserted: number;
  updated: number;
}

export interface DatasetTiles {
  dataset: DatasetOut;
  tiles: TileSummary[];
}

export function createDataset(body: CreateDatasetBody): Promise<DatasetOut> {
  return fetchJson<DatasetOut>("/datasets", {
    method: "POST",
    headers: mutationHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
}

export function uploadDataset(body: UploadDatasetBody): Promise<DatasetOut> {
  const form = new FormData();
  form.set("name", body.name);
  form.set("tile_side", String(body.tile_side));
  form.set("overlap", String(body.overlap));
  form.set("image", body.image);
  form.set("legend", body.legend);

  return fetchJson<DatasetOut>("/datasets/upload", {
    method: "POST",
    headers: mutationHeaders(),
    body: form,
  });
}

export function getDatasets(): Promise<DatasetOut[]> {
  return fetchJson<DatasetOut[]>("/datasets");
}

export function getDataset(name: string): Promise<DatasetTiles> {
  return fetchJson<DatasetTiles>(`/datasets/${encodeURIComponent(name)}`);
}

export function getTile(name: string, row: number, col: number): Promise<TileDetail> {
  return fetchJson<TileDetail>(`/datasets/${encodeURIComponent(name)}/tiles/${row}/${col}`);
}

export function uploadTiles(name: string, tiles: UploadTileBody[]): Promise<UploadTilesResult> {
  return fetchJson<UploadTilesResult>(`/datasets/${encodeURIComponent(name)}/tiles`, {
    method: "POST",
    headers: mutationHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ tiles }),
  });
}

export async function deleteDataset(name: string): Promise<void> {
  await fetchJson<void>(`/datasets/${encodeURIComponent(name)}`, {
    method: "DELETE",
    headers: mutationHeaders(),
  });
}

export function patchTileGabarito(
  name: string,
  row: number,
  col: number,
  gabaritoItems: Item[],
): Promise<TileDetail> {
  return fetchJson<TileDetail>(`/datasets/${encodeURIComponent(name)}/tiles/${row}/${col}/gabarito`, {
    method: "PATCH",
    headers: mutationHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ gabarito_items: gabaritoItems }),
  });
}

export function premarkTile(name: string, row: number, col: number): Promise<TileDetail> {
  return fetchJson<TileDetail>(`/datasets/${encodeURIComponent(name)}/tiles/${row}/${col}/premark`, {
    method: "POST",
    headers: mutationHeaders(),
  });
}

export function tileImageUrl(name: string, row: number, col: number): string {
  return `${API}/datasets/${encodeURIComponent(name)}/tiles/${row}/${col}/image`;
}

export async function downloadDatasetExport(name: string): Promise<Blob> {
  const response = await fetch(`${API}/datasets/${encodeURIComponent(name)}/export.png`, {
    headers: mutationHeaders(),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`API ${response.status}: ${detail || response.statusText}`);
  }
  return response.blob();
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, init);
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`API ${response.status}: ${detail || response.statusText}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

function mutationHeaders(base?: HeadersInit): Headers {
  const headers = new Headers(base);
  if (API_KEY !== undefined && API_KEY !== "") {
    headers.set("X-API-Key", API_KEY);
  }
  return headers;
}
