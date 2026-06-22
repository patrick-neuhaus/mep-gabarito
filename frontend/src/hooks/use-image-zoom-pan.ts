import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from "react";

// Reaproveitado do supply-mep-v2 (apps/web/src/hooks/use-image-zoom-pan.ts).
// Zoom estilo Figma (wheel+ctrl/meta, ancorado no cursor) + pan (botão-meio ou alt+arrasta).
// Sensibilidade do zoom por roda/trackpad. Quanto maior, mais agressivo por "tick".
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
  const [dragStart, setDragStart] = useState<Point | null>(null);

  const clampZoom = useCallback((value: number) => clamp(value, minZoom, maxZoom), [maxZoom, minZoom]);

  const setZoom = useCallback(
    (nextZoom: number | ((current: number) => number)) => {
      setZoomState((current) => {
        const raw = typeof nextZoom === "function" ? nextZoom(current) : nextZoom;
        const next = clampZoom(raw);
        onZoomChange?.(next);
        return next;
      });
    },
    [clampZoom, onZoomChange],
  );

  const setPan = useCallback((nextPan: Point) => {
    setPanState(nextPan);
  }, []);

  // Zoom ancorado: mantém o ponto `anchor` fixo na tela (default = centro do container).
  const zoomBy = useCallback(
    (factor: number, anchor?: Point) => {
      const container = containerRef.current;
      const point =
        anchor ?? (container ? { x: container.clientWidth / 2, y: container.clientHeight / 2 } : { x: 0, y: 0 });
      setZoomState((current) => {
        const next = clampZoom(current * factor);
        const ratio = next / current;
        setPanState((currentPan) => ({
          x: point.x - (point.x - currentPan.x) * ratio,
          y: point.y - (point.y - currentPan.y) * ratio,
        }));
        onZoomChange?.(next);
        return next;
      });
    },
    [clampZoom, onZoomChange],
  );

  const zoomIn = useCallback(() => zoomBy(zoomFactor), [zoomBy, zoomFactor]);
  const zoomOut = useCallback(() => zoomBy(1 / zoomFactor), [zoomBy, zoomFactor]);
  const reset = useCallback(() => {
    const next = clampZoom(initialZoom);
    setZoomState(next);
    setPanState({ x: 0, y: 0 });
    onZoomChange?.(next);
  }, [clampZoom, initialZoom, onZoomChange]);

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

      // Zoom proporcional ao deslocamento da roda/trackpad (suave, estilo Figma).
      const step = Math.exp(-event.deltaY * WHEEL_ZOOM_SENSITIVITY);
      setZoomState((currentZoom) => {
        const nextZoom = clampZoom(currentZoom * step);
        const ratio = nextZoom / currentZoom;
        setPanState((currentPan) => ({
          x: mouse.x - (mouse.x - currentPan.x) * ratio,
          y: mouse.y - (mouse.y - currentPan.y) * ratio,
        }));
        onZoomChange?.(nextZoom);
        return nextZoom;
      });
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, [clampZoom, onZoomChange]);

  const onMouseDown = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (event.button !== 1 && !event.altKey) return;
      event.preventDefault();
      setDragStart({ x: event.clientX - pan.x, y: event.clientY - pan.y });
    },
    [pan.x, pan.y],
  );

  const onMouseMove = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!dragStart) return;
      setPanState({ x: event.clientX - dragStart.x, y: event.clientY - dragStart.y });
    },
    [dragStart],
  );

  const stopDrag = useCallback(() => setDragStart(null), []);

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
      onMouseDown,
      onMouseMove,
      onMouseUp: stopDrag,
      onMouseLeave: stopDrag,
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
