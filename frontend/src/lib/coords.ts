export type BBoxNorm = [number, number, number, number];
export type PixelBox = [number, number, number, number];

export function normToPx(bbox: BBoxNorm, w: number, h: number): PixelBox {
  const [yMin, xMin, yMax, xMax] = bbox;
  const x0 = (xMin / 1000) * w;
  const y0 = (yMin / 1000) * h;
  const x1 = (xMax / 1000) * w;
  const y1 = (yMax / 1000) * h;
  return [x0, y0, x1, y1];
}

export function pxToNorm(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w: number,
  h: number,
): BBoxNorm {
  const yMin = round3(clamp((y0 / h) * 1000));
  const xMin = round3(clamp((x0 / w) * 1000));
  const yMax = round3(clamp((y1 / h) * 1000));
  const xMax = round3(clamp((x1 / w) * 1000));
  return [yMin, xMin, yMax, xMax];
}

function clamp(value: number): number {
  return Math.min(1000, Math.max(0, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
