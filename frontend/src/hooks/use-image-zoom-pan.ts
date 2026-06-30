import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from "react";

// Reaproveitado do supply-mep-v2 (apps/web/src/hooks/use-image-zoom-pan.ts).
// Versão StrictMode-safe: zoomRef/panRef como espelhos síncronos + applyZoomAt puro.
// Zoom estilo Figma (ctrl/meta+wheel ancorado no cursor). Plain-wheel e pan são tratados no Editor.
const WHEEL_ZOOM_SENSITIVITY = 0.0015;

type Point = {
  x: number;
  y: number;
};

type UseImageZoomPanOptions = {
  initialZoom?: number;
  minZoom?: number;
  maxZoom?: number;
  zoomFactor?: number;
  onZoomChange?: (zoom: number) => void;
};

export type UseImageZoomPanResult = {
  zoom: number;
  pan: Point;
  setZoom: (zoom: number | ((current: number) => number)) => void;
  setPan: (pan: Point) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Multiplica o zoom por `factor`, ancorando no ponto `anchor` (px no container) ou no centro. */
  zoomBy: (factor: number, anchor?: Point) => void;
  reset: () => void;
  transformStyle: CSSProperties;
  containerProps: {
    ref: RefObject<HTMLDivElement | null>;
    onMouseDown: (event: MouseEvent<HTMLDivElement>) => void;
    onMouseMove: (event: MouseEvent<HTMLDivElement>) => void;
    onMouseUp: () => void;
    onMouseLeave: () => void;
  };
};

export function useImageZoomPan({
  initialZoom = 1,
  minZoom = 0.2,
  maxZoom = 6,
  zoomFactor = 1.1,
  onZoomChange,
}: UseImageZoomPanOptions = {}): UseImageZoomPanResult {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoomState] = useState(() => clamp(initialZoom, minZoom, maxZoom));
  const [pan, setPanState] = useState<Point>({ x: 0, y: 0 });

  // Espelhos síncronos do estado, lidos dentro de handlers (wheel) e no cálculo da âncora,
  // sem setState aninhado — que o StrictMode duplicaria em dev, torcendo a âncora do zoom.
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;

  const clampZoom = useCallback((value: number) => clamp(value, minZoom, maxZoom), [maxZoom, minZoom]);

  const setZoom = useCallback(
    (nextZoom: number | ((current: number) => number)) => {
      const current = zoomRef.current;
      const raw = typeof nextZoom === "function" ? nextZoom(current) : nextZoom;
      const next = clampZoom(raw);
      zoomRef.current = next;
      setZoomState(next);
      onZoomChange?.(next);
    },
    [clampZoom, onZoomChange],
  );

  const setPan = useCallback((nextPan: Point) => {
    panRef.current = nextPan;
    setPanState(nextPan);
  }, []);

  // Aplica um novo zoom ancorado em `anchor` (px no container), mexendo zoom e pan JUNTOS
  // e de forma PURA — sem setState aninhado, senão o StrictMode aplica o pan 2x e a âncora escorrega.
  const applyZoomAt = useCallback(
    (rawZoom: number, anchor: Point) => {
      const currentZoom = zoomRef.current;
      const nextZoom = clampZoom(rawZoom);
      if (nextZoom === currentZoom) return;
      const ratio = nextZoom / currentZoom;
      const currentPan = panRef.current;
      const nextPan = {
        x: anchor.x - (anchor.x - currentPan.x) * ratio,
        y: anchor.y - (anchor.y - currentPan.y) * ratio,
      };
      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoomState(nextZoom);
      setPanState(nextPan);
      onZoomChange?.(nextZoom);
    },
    [clampZoom, onZoomChange],
  );

  // Zoom ancorado: mantém o ponto `anchor` fixo na tela (default = centro do container).
  const zoomBy = useCallback(
    (factor: number, anchor?: Point) => {
      const container = containerRef.current;
      const point =
        anchor ?? (container ? { x: container.clientWidth / 2, y: container.clientHeight / 2 } : { x: 0, y: 0 });
      applyZoomAt(zoomRef.current * factor, point);
    },
    [applyZoomAt],
  );

  const zoomIn = useCallback(() => zoomBy(zoomFactor), [zoomBy, zoomFactor]);
  const zoomOut = useCallback(() => zoomBy(1 / zoomFactor), [zoomBy, zoomFactor]);
  const reset = useCallback(() => {
    const next = clampZoom(initialZoom);
    zoomRef.current = next;
    panRef.current = { x: 0, y: 0 };
    setZoomState(next);
    setPanState({ x: 0, y: 0 });
    onZoomChange?.(next);
  }, [clampZoom, initialZoom, onZoomChange]);

  // ctrl/meta+wheel = zoom ancorado no cursor (StrictMode-safe via applyZoomAt).
  // Plain-wheel sem modificador retorna cedo — pan é tratado no Editor.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();

      const rect = container.getBoundingClientRect();
      const mouse = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };

      // Zoom proporcional ao deslocamento da roda/trackpad (suave, estilo Figma),
      // ancorado no cursor. applyZoomAt mexe zoom+pan juntos e puros (StrictMode-safe).
      const step = Math.exp(-event.deltaY * WHEEL_ZOOM_SENSITIVITY);
      applyZoomAt(zoomRef.current * step, mouse);
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, [applyZoomAt]);

  // onMouseDown/Move/Up no containerProps ficam como no-ops: o pan é controlado inteiramente
  // pelo Editor (space/alt/meio/arrasto-vazio), que usa setPan diretamente.
  // Mantemos os handlers na API pública para não quebrar a assinatura, mas eles não fazem nada —
  // o Editor NÃO os conecta ao viewport (evita dobrar o pan).
  const noop = useCallback(() => undefined, []);
  const noopMouse = useCallback((_event: MouseEvent<HTMLDivElement>) => undefined, []);

  return {
    zoom,
    pan,
    setZoom,
    setPan,
    zoomIn,
    zoomOut,
    zoomBy,
    reset,
    transformStyle: {
      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
      transformOrigin: "0 0",
    },
    containerProps: {
      ref: containerRef,
      onMouseDown: noopMouse,
      onMouseMove: noopMouse,
      onMouseUp: noop,
      onMouseLeave: noop,
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
