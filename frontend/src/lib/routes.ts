export type Route =
  | { name: "gallery" }
  | { name: "datasets" }
  | { name: "dataset"; dataset: string }
  | { name: "tile"; dataset: string; row: number; col: number };

export function matchRoute(path: string): Route {
  const clean = path.split("?")[0].replace(/\/+$/, "");
  const seg = clean.split("/").filter(Boolean).map(decodeURIComponent);
  if (seg[0] !== "comparador") return { name: "gallery" };
  if (seg.length === 1) return { name: "datasets" };
  if (seg.length === 2) return { name: "dataset", dataset: seg[1] };
  const row = Number(seg[2]);
  const col = Number(seg[3]);
  if (seg.length === 4 && Number.isInteger(row) && Number.isInteger(col)) {
    return { name: "tile", dataset: seg[1], row, col };
  }
  return { name: "datasets" };
}

export const toGallery = () => "/";
export const toDatasets = () => "/comparador";
export const toDataset = (d: string) => `/comparador/${encodeURIComponent(d)}`;
export const toTile = (d: string, row: number, col: number) =>
  `/comparador/${encodeURIComponent(d)}/${row}/${col}`;
