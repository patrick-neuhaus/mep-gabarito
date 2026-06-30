import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";
import { tileImageUrl } from "../../api/compare";
import { useImageZoomPan } from "../../hooks/use-image-zoom-pan";
import type { CompareResult, MatchKind } from "../../lib/compare";
import type { BBoxNorm } from "../../lib/coords";
import type { Item } from "../../lib/parse";

type OverlayMode = "gab" | "ia" | "both";
type BackgroundMode = "color" | "muted" | "gray";
type OverlayKind = MatchKind | "missing" | "extra";
type OverlaySide = "gab" | "ia";

export interface CompareTileImage {
  datasetName: string;
  row: number;
  col: number;
  imageName: string;
  width: number;
  height: number;
}

interface OverlayBox {
  id: string;
  item: Item;
  kind: OverlayKind;
  side: OverlaySide;
}

interface Tone {
  label: string;
  color: string;
}

interface CompareOverlayProps {
  image: CompareTileImage;
  result: CompareResult;
}

const tones: Record<OverlayKind, Tone> = {
  exato: { label: "Exato", color: "#34d399" },
  nomenclatura: { label: "Nomenclatura", color: "#facc15" },
  divergente: { label: "Divergente", color: "#fb923c" },
  missing: { label: "Faltando", color: "#f87171" },
  extra: { label: "Sobrando", color: "#f472b6" },
};

export function CompareOverlay({ image, result }: CompareOverlayProps) {
  const [mode, setMode] = useState<OverlayMode>("both");
  const [backgroundMode, setBackgroundMode] = useState<BackgroundMode>("muted");
  const [isPanning, setIsPanning] = useState(false);
  const zoomPan = useImageZoomPan({ minZoom: 0.1, maxZoom: 12, zoomFactor: 1.2 });
  const viewportRef = zoomPan.containerProps.ref as unknown as RefObject<HTMLDivElement>;
  const panRef = useRef(zoomPan.pan);
  const panDragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  const didFitRef = useRef<string | null>(null);
  const imageKey = `${image.datasetName}:${image.row}:${image.col}`;

  panRef.current = zoomPan.pan;

  const gabBoxes = useMemo<OverlayBox[]>(() => {
    const matched = result.matched.map((pair, index) => ({
      id: `gab-matched-${pair.gab.id}-${index}`,
      item: pair.gab,
      kind: pair.kind,
      side: "gab" as const,
    }));
    const missing = result.missing.map((item, index) => ({
      id: `gab-missing-${item.id}-${index}`,
      item,
      kind: "missing" as const,
      side: "gab" as const,
    }));
    return [...matched, ...missing];
  }, [result]);

  const iaBoxes = useMemo<OverlayBox[]>(() => {
    const matched = result.matched.map((pair, index) => ({
      id: `ia-matched-${pair.ia.id}-${index}`,
      item: pair.ia,
      kind: pair.kind,
      side: "ia" as const,
    }));
    const extra = result.extra.map((item, index) => ({
      id: `ia-extra-${item.id}-${index}`,
      item,
      kind: "extra" as const,
      side: "ia" as const,
    }));
    return [...matched, ...extra];
  }, [result]);

  const handleFitToView = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport === null) {
      return;
    }
    const margin = 48;
    const availableWidth = Math.max(1, viewport.clientWidth - margin);
    const availableHeight = Math.max(1, viewport.clientHeight - margin);
    const fitZoom = Math.min(
      1,
      Math.max(0.1, Math.min(availableWidth / image.width, availableHeight / image.height)),
    );
    zoomPan.setZoom(fitZoom);
    zoomPan.setPan({
      x: Math.max(24, (viewport.clientWidth - image.width * fitZoom) / 2),
      y: Math.max(24, (viewport.clientHeight - image.height * fitZoom) / 2),
    });
  }, [image.height, image.width, viewportRef, zoomPan.setPan, zoomPan.setZoom]);

  useEffect(() => {
    didFitRef.current = null;
  }, [imageKey]);

  useEffect(() => {
    if (didFitRef.current === imageKey) {
      return;
    }

    let frame = 0;
    let tries = 0;
    const tryFit = () => {
      const viewport = viewportRef.current;
      if ((viewport === null || viewport.clientWidth === 0 || viewport.clientHeight === 0) && tries < 120) {
        tries += 1;
        frame = requestAnimationFrame(tryFit);
        return;
      }
      if (viewport === null || viewport.clientWidth === 0 || viewport.clientHeight === 0) {
        return;
      }
      didFitRef.current = imageKey;
      handleFitToView();
    };

    frame = requestAnimationFrame(tryFit);
    return () => cancelAnimationFrame(frame);
  }, [handleFitToView, imageKey, viewportRef]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) {
      return;
    }

    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        return;
      }
      event.preventDefault();
      const dx = event.shiftKey ? event.deltaY : event.deltaX;
      const dy = event.shiftKey ? 0 : event.deltaY;
      zoomPan.setPan({ x: panRef.current.x - dx, y: panRef.current.y - dy });
    };

    viewport.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", handleWheel);
  }, [viewportRef, zoomPan.setPan]);

  useEffect(() => {
    function handleMouseMove(event: MouseEvent) {
      if (panDragRef.current === null) {
        return;
      }
      zoomPan.setPan({
        x: panDragRef.current.panX + (event.clientX - panDragRef.current.startX),
        y: panDragRef.current.panY + (event.clientY - panDragRef.current.startY),
      });
    }

    function handleMouseUp() {
      if (panDragRef.current === null) {
        return;
      }
      panDragRef.current = null;
      setIsPanning(false);
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [zoomPan.setPan]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isEditableTarget(event.target)) {
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        handleFitToView();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleFitToView]);

  function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    panDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
    };
    setIsPanning(true);
  }

  const showGab = mode === "gab" || mode === "both";
  const showIa = mode === "ia" || mode === "both";
  const backgroundStyle = getBackgroundStyle(backgroundMode);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-3 gap-y-2 border-b border-zinc-800 bg-zinc-950 px-3 py-2">
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 p-1">
            <ModeButton active={mode === "gab"} onClick={() => setMode("gab")}>
              Gabarito
            </ModeButton>
            <ModeButton active={mode === "ia"} onClick={() => setMode("ia")}>
              IA
            </ModeButton>
            <ModeButton active={mode === "both"} onClick={() => setMode("both")}>
              Ambos
            </ModeButton>
          </div>

          <div className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 p-1">
            <ModeButton active={backgroundMode === "color"} onClick={() => setBackgroundMode("color")}>
              Cor
            </ModeButton>
            <ModeButton active={backgroundMode === "muted"} onClick={() => setBackgroundMode("muted")}>
              Esmaecido
            </ModeButton>
            <ModeButton active={backgroundMode === "gray"} onClick={() => setBackgroundMode("gray")}>
              Cinza
            </ModeButton>
          </div>
        </div>

        <div className="order-last min-w-0 flex-1 basis-full sm:order-none sm:basis-auto">
          <Legend />
        </div>

        <div className="flex shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 p-1">
          <button type="button" className={toolButtonClass()} onClick={zoomPan.zoomOut}>
            -
          </button>
          <button type="button" className={toolButtonClass()} title="Ajustar à tela" aria-label="Ajustar à tela" onClick={handleFitToView}>
            {Math.round(zoomPan.zoom * 100)}%
          </button>
          <button type="button" className={toolButtonClass()} onClick={zoomPan.zoomIn}>
            +
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="relative min-h-0 flex-1 touch-none overflow-hidden bg-zinc-900"
        style={{ cursor: isPanning ? "grabbing" : "grab" }}
        onMouseDown={handleMouseDown}
        aria-label="Overlay comparativo"
      >
        <div
          className="absolute left-0 top-0 select-none"
          style={{
            width: image.width,
            height: image.height,
            ...zoomPan.transformStyle,
          }}
        >
          <img
            src={tileImageUrl(image.datasetName, image.row, image.col)}
            alt={image.imageName}
            draggable={false}
            className="pointer-events-none absolute inset-0 z-0 h-full w-full object-fill"
            style={backgroundStyle}
          />
          <div className="absolute inset-0 z-10">
            {showGab ? gabBoxes.map((box) => <OverlayBoxView key={box.id} box={box} />) : null}
          </div>
          <div className="absolute inset-0 z-20">
            {showIa ? iaBoxes.map((box) => <OverlayBoxView key={box.id} box={box} />) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function getBackgroundStyle(mode: BackgroundMode): CSSProperties {
  if (mode === "color") {
    return { opacity: 1 };
  }
  if (mode === "gray") {
    return { filter: "grayscale(1)", opacity: 0.9 };
  }
  return { opacity: 0.85 };
}

function OverlayBoxView({ box }: { box: OverlayBox }) {
  const tone = tones[box.kind];
  const isIa = box.side === "ia";
  const labelClass = isIa
    ? "bottom-0 translate-y-full rounded-b-sm"
    : "top-0 -translate-y-full rounded-t-sm";

  return (
    <div
      className="pointer-events-none absolute rounded-[2px]"
      style={{
        ...bboxStyle(box.item.bbox_2d),
        border: `2px ${isIa ? "dashed" : "solid"} ${tone.color}`,
        backgroundColor: `${tone.color}22`,
        boxShadow: `0 0 0 1px ${tone.color}55`,
      }}
      title={`${box.side.toUpperCase()} ${box.item.text}`}
    >
      <span
        className={`absolute left-0 max-w-[220px] truncate px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-zinc-950 ${labelClass}`}
        style={{ backgroundColor: tone.color }}
      >
        {box.item.ambiguous ? "? " : ""}
        {box.item.text || "sem texto"}
      </span>
    </div>
  );
}

function ModeButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      className={[
        "h-8 rounded px-3 text-sm font-medium",
        active ? "bg-cyan-300 text-zinc-950" : "text-zinc-200 hover:bg-zinc-800 hover:text-zinc-50",
      ].join(" ")}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
      {(["exato", "nomenclatura", "divergente", "missing", "extra"] as OverlayKind[]).map((kind) => (
        <span key={kind} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tones[kind].color }} />
          {tones[kind].label}
        </span>
      ))}
    </div>
  );
}

function bboxStyle(bbox: BBoxNorm): CSSProperties {
  const [yMin, xMin, yMax, xMax] = bbox;
  return {
    left: `${xMin / 10}%`,
    top: `${yMin / 10}%`,
    width: `${(xMax - xMin) / 10}%`,
    height: `${(yMax - yMin) / 10}%`,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable;
}

function toolButtonClass(): string {
  return "h-8 rounded px-3 text-sm font-medium text-zinc-200 hover:bg-zinc-800 hover:text-zinc-50";
}
