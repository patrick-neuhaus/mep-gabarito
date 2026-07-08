import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { normToPx, pxToNorm, type BBoxNorm, type PixelBox } from "../../lib/coords";
import type { Item, ItemStatus, ItemType } from "../../lib/parse";
import { useImageZoomPan } from "../../hooks/use-image-zoom-pan";
import { BboxNumericEditor } from "./BboxNumericEditor";
import type { EditorAction, EditorBg, EditorColorScheme, EditorImage, EditorState } from "./state";
import { buildExport, downloadJson, exportFilename, postGabarito } from "../../api/gabaritos";

interface EditorProps {
  state: EditorState;
  dispatch: Dispatch<EditorAction>;
  onBack: () => void;
  /** Called when the user wants to save to the gallery without POST/download. */
  onSave?: (items: Item[]) => void;
  /** Save + mark validado + advance to next pending tile (review loop). */
  onCorrigido?: (items: Item[]) => void;
  onPreviousTile?: () => void;
  onNextTile?: () => void;
  /** "Fechar gabarito" (POST /gabaritos + download) — só no fluxo galeria. Default true. */
  showClose?: boolean;
}

type Point = {
  x: number;
  y: number;
};

type ResizeCorner = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

type DragState =
  | {
      kind: "move";
      id: string;
      startClient: Point;
      startBox: PixelBox;
    }
  | {
      kind: "resize";
      id: string;
      corner: ResizeCorner;
      startClient: Point;
      startBox: PixelBox;
    }
  | {
      kind: "add";
      startImage: Point;
    };

type DraftBox = {
  id: string;
  bbox: BBoxNorm;
} | null;

const minBoxPx = 3;
const ductColors: Record<string, string> = {
  blue: "#38bdf8",
  red: "#fb7185",
  orange: "#fb923c",
  green: "#34d399",
  yellow: "#facc15",
  purple: "#a78bfa",
  cyan: "#22d3ee",
  pink: "#f472b6",
  gray: "#a1a1aa",
  grey: "#a1a1aa",
  black: "#18181b",
  white: "#f8fafc",
};

const categoryColors: Record<string, string> = {
  novo: "#34d399",
  existente: "#38bdf8",
  demolir: "#fb7185",
  revisar: "#facc15",
  suprimento: "#a78bfa",
};

const colorOptions = ["", "blue", "red", "orange", "green", "yellow", "purple", "cyan", "pink", "gray"];
const categoryOptions = ["", "novo", "existente", "demolir", "revisar", "suprimento"];

export function Editor({ state, dispatch, onBack, onSave, onCorrigido, onPreviousTile, onNextTile, showClose = true }: EditorProps) {
  const image = state.image;
  const zoomPan = useImageZoomPan({ minZoom: 0.1, maxZoom: 12, zoomFactor: 1.2 });
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [draftBox, setDraftBox] = useState<DraftBox>(null);
  const [addDraft, setAddDraft] = useState<BBoxNorm | null>(null);
  const [closing, setClosing] = useState(false);
  const [closeMsg, setCloseMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const tileHotkeysEnabled = onCorrigido !== undefined || onPreviousTile !== undefined || onNextTile !== undefined;

  // --- Pan state (whiteboard model) ---
  const [spaceHeld, setSpaceHeld] = useState(false);
  const spaceHeldRef = useRef(false); // mirror síncrono — lido em mousedown sem closure defasado
  const [isPanning, setIsPanning] = useState(false);
  const panDragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  // panRef espelha zoomPan.pan para leitura dentro do listener nativo de wheel
  const panRef = useRef(zoomPan.pan);
  panRef.current = zoomPan.pan;
  // ref para auto-fit: dispara uma vez por imagem
  const didFitRef = useRef<string | null>(null);

  const selectedItem = useMemo(
    () => state.items.find((item) => item.id === state.selectedId) ?? null,
    [state.items, state.selectedId],
  );

  useEffect(() => {
    dispatch({
      type: "SET_VIEW",
      view: {
        zoom: zoomPan.zoom,
        panX: zoomPan.pan.x,
        panY: zoomPan.pan.y,
      },
    });
  }, [dispatch, zoomPan.pan.x, zoomPan.pan.y, zoomPan.zoom]);

  // handleFitToView — centraliza a imagem inteira no viewport
  const handleFitToView = useCallback(() => {
    const viewport = zoomPan.containerProps.ref.current;
    if (viewport === null || image === null) {
      return;
    }
    const margin = 48;
    const fitZoom = Math.min(
      1,
      Math.max(0.1, Math.min((viewport.clientWidth - margin) / image.width, (viewport.clientHeight - margin) / image.height)),
    );
    zoomPan.setZoom(fitZoom);
    zoomPan.setPan({
      x: Math.max(24, (viewport.clientWidth - image.width * fitZoom) / 2),
      y: Math.max(24, (viewport.clientHeight - image.height * fitZoom) / 2),
    });
  }, [image, zoomPan]);

  // Auto-fit ao abrir: dispara uma vez por imagem. Retenta a cada frame até o
  // viewport ter dimensões reais — no mount o clientWidth pode ser 0 por um frame,
  // e sem retry o fit nunca acontecia (abria em 100% no canto). Cap de ~2s.
  useEffect(() => {
    if (image === null) return;
    if (didFitRef.current === image.name) return;
    let raf = 0;
    let tries = 0;
    const tryFit = () => {
      const viewport = zoomPan.containerProps.ref.current;
      if ((!viewport || viewport.clientWidth === 0 || viewport.clientHeight === 0) && tries < 120) {
        tries += 1;
        raf = requestAnimationFrame(tryFit);
        return;
      }
      if (!viewport || viewport.clientWidth === 0 || viewport.clientHeight === 0) return;
      didFitRef.current = image.name;
      handleFitToView();
    };
    raf = requestAnimationFrame(tryFit);
    return () => cancelAnimationFrame(raf);
  }, [image, handleFitToView, zoomPan.containerProps.ref]);

  // centro do viewport para zoom por teclado
  const viewportCenter = useCallback((): Point => {
    const container = zoomPan.containerProps.ref.current;
    if (!container) return { x: 0, y: 0 };
    return { x: container.clientWidth / 2, y: container.clientHeight / 2 };
  }, [zoomPan.containerProps.ref]);

  // --- Plain-wheel = pan (listener nativo no viewport) ---
  useEffect(() => {
    const container = zoomPan.containerProps.ref.current;
    if (!container) return;
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return; // deixa o hook tratar zoom
      event.preventDefault();
      const dx = event.shiftKey ? event.deltaY : event.deltaX;
      const dy = event.shiftKey ? 0 : event.deltaY;
      zoomPan.setPan({ x: panRef.current.x - dx, y: panRef.current.y - dy });
    };
    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomPan.containerProps.ref, zoomPan.setPan]);

  // --- Space-to-pan + teclado zoom/fit ---
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isEditableTarget(event.target)) return;

      // Space → pan mode
      if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) {
          spaceHeldRef.current = true;
          setSpaceHeld(true);
        }
        return;
      }

      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && onCorrigido !== undefined) {
        event.preventDefault();
        onCorrigido(state.items);
        return;
      }
      if (event.key === "[" && onPreviousTile !== undefined) {
        event.preventDefault();
        onPreviousTile();
        return;
      }
      if (event.key === "]" && onNextTile !== undefined) {
        event.preventDefault();
        onNextTile();
        return;
      }
      if (tileHotkeysEnabled && key === "n" && !state.addMode) {
        event.preventDefault();
        dispatch({ type: "TOGGLE_ADD" });
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        dispatch({ type: event.shiftKey ? "REDO" : "UNDO" });
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "y") {
        event.preventDefault();
        dispatch({ type: "REDO" });
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && state.selectedId !== null) {
        event.preventDefault();
        dispatch({ type: "DELETE", id: state.selectedId });
        return;
      }

      // Zoom teclado estilo Figma
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomPan.zoomBy(1.2, viewportCenter());
        return;
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomPan.zoomBy(1 / 1.2, viewportCenter());
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        handleFitToView();
        return;
      }
    }

    function handleKeyUp(event: KeyboardEvent) {
      if (event.code === "Space") {
        spaceHeldRef.current = false;
        setSpaceHeld(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [dispatch, handleFitToView, onCorrigido, onNextTile, onPreviousTile, state.addMode, state.items, state.selectedId, tileHotkeysEnabled, viewportCenter, zoomPan]);

  // --- Move/resize/add drag (listeners globais, só quando dragState ativo) ---
  useEffect(() => {
    if (image === null || dragState === null) {
      return;
    }

    function handleMouseMove(event: MouseEvent) {
      event.preventDefault();
      if (image === null || dragState === null) {
        return;
      }

      if (dragState.kind === "add") {
        const currentImage = clientToImagePoint(event.clientX, event.clientY, image, zoomPan);
        const bbox = addBBoxFromPoints(dragState.startImage, currentImage, image);
        setAddDraft(bbox);
        return;
      }

      const bbox = bboxForDrag(dragState, event.clientX, event.clientY, image, zoomPan.zoom);
      setDraftBox({ id: dragState.id, bbox });
    }

    function handleMouseUp(event: MouseEvent) {
      event.preventDefault();
      if (image === null || dragState === null) {
        return;
      }

      if (dragState.kind === "add") {
        const end = clientToImagePoint(event.clientX, event.clientY, image, zoomPan);
        const bbox = addBBoxFromPoints(dragState.startImage, end, image);
        if (isUsableBBox(bbox, image)) {
          dispatch({ type: "ADD", item: newItem(bbox) });
        }
      } else {
        const bbox = bboxForDrag(dragState, event.clientX, event.clientY, image, zoomPan.zoom);
        dispatch({ type: dragState.kind === "move" ? "MOVE" : "RESIZE", id: dragState.id, bbox_2d: bbox });
      }

      setDragState(null);
      setDraftBox(null);
      setAddDraft(null);
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [dispatch, dragState, image, zoomPan]);

  // --- Pan drag (mousemove/mouseup globais, só quando panDragRef ativo) ---
  useEffect(() => {
    function handlePanMove(event: MouseEvent) {
      if (!panDragRef.current) return;
      zoomPan.setPan({
        x: panDragRef.current.panX + (event.clientX - panDragRef.current.startX),
        y: panDragRef.current.panY + (event.clientY - panDragRef.current.startY),
      });
    }
    function handlePanUp() {
      if (!panDragRef.current) return;
      panDragRef.current = null;
      setIsPanning(false);
    }
    window.addEventListener("mousemove", handlePanMove);
    window.addEventListener("mouseup", handlePanUp);
    return () => {
      window.removeEventListener("mousemove", handlePanMove);
      window.removeEventListener("mouseup", handlePanUp);
    };
  }, [zoomPan]);

  if (image === null) {
    return null;
  }
  const activeImage = image;
  const viewportRef = zoomPan.containerProps.ref as unknown as RefObject<HTMLDivElement>;

  // Inicia pan: space segurado, alt, botão-meio, ou arrasto vazio em modo normal
  function startPan(event: ReactMouseEvent<HTMLDivElement>) {
    panDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      panX: zoomPan.pan.x,
      panY: zoomPan.pan.y,
    };
    setIsPanning(true);
  }

  function handleViewportMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    // Space segurado → pan por cima de tudo, inclusive caixas
    if (spaceHeldRef.current) {
      event.preventDefault();
      startPan(event);
      return;
    }
    // Alt ou botão-meio → pan
    if (event.altKey || event.button === 1) {
      event.preventDefault();
      startPan(event);
      return;
    }
    // Botão esquerdo no viewport vazio (não numa caixa — caixas fazem stopPropagation):
    // em add-mode → handleStageMouseDown cuida; senão pan (arrastar vazio = navegar)
    if (event.button === 0 && !state.addMode) {
      // O alvo chegou aqui pois caixas deram stopPropagation. É área vazia → pan.
      event.preventDefault();
      startPan(event);
    }
  }

  function handleStageMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    if (!state.addMode || event.button !== 0 || event.altKey) {
      return;
    }
    // Se espaço segurado → cede pro pan (não faz stopPropagation, pan assume no viewport)
    if (spaceHeldRef.current) {
      return;
    }

    event.preventDefault();
    const startImage = clientToImagePoint(event.clientX, event.clientY, activeImage, zoomPan);
    setDragState({ kind: "add", startImage });
    setAddDraft(addBBoxFromPoints(startImage, startImage, activeImage));
    dispatch({ type: "SELECT", id: null });
  }

  async function handleClose() {
    if (state.items.length === 0) {
      setCloseMsg({ kind: "err", text: "Nenhuma caixa pra fechar." });
      return;
    }
    const empty = state.items.filter((item) => item.text.trim() === "").length;
    if (empty > 0) {
      setCloseMsg({ kind: "err", text: `${empty} caixa(s) sem texto. Preencha antes de fechar.` });
      return;
    }
    setClosing(true);
    setCloseMsg(null);
    try {
      const { id } = await postGabarito(state);
      downloadJson(exportFilename(activeImage.name), buildExport(state, new Date().toISOString()));
      setCloseMsg({ kind: "ok", text: `Gabarito salvo (${id.slice(0, 8)}) e JSON baixado.` });
    } catch (error) {
      setCloseMsg({ kind: "err", text: error instanceof Error ? error.message : "Falha ao fechar." });
    } finally {
      setClosing(false);
    }
  }

  const imageStyle = getImageStyle(state.bg);

  // Cursor do viewport: isPanning > space > addMode > default
  const viewportCursor = isPanning ? "grabbing" : spaceHeld ? "grab" : state.addMode ? "crosshair" : "default";

  return (
    <main className="flex h-screen min-h-screen flex-col bg-zinc-950 text-zinc-50">
      <EditorToolbar
        image={activeImage}
        bg={state.bg}
        colorScheme={state.colorScheme}
        addMode={state.addMode}
        canUndo={state.history.past.length > 0}
        canRedo={state.history.future.length > 0}
        zoom={zoomPan.zoom}
        onBack={onBack}
        onSave={onSave !== undefined ? () => onSave(state.items) : undefined}
        onCorrigido={onCorrigido !== undefined ? () => onCorrigido(state.items) : undefined}
        showClose={showClose}
        onBg={(bg) => dispatch({ type: "SET_BG", bg })}
        onScheme={(colorScheme) => dispatch({ type: "SET_SCHEME", colorScheme })}
        onToggleAdd={() => dispatch({ type: "TOGGLE_ADD" })}
        onUndo={() => dispatch({ type: "UNDO" })}
        onRedo={() => dispatch({ type: "REDO" })}
        onZoomIn={zoomPan.zoomIn}
        onZoomOut={zoomPan.zoomOut}
        onFit={handleFitToView}
        onClose={handleClose}
        closing={closing}
      />

      {closeMsg !== null ? (
        <div
          className={[
            "px-4 py-2 text-sm",
            closeMsg.kind === "ok" ? "bg-emerald-950/60 text-emerald-200" : "bg-red-950/60 text-red-200",
          ].join(" ")}
          role="status"
        >
          {closeMsg.text}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden border-t border-zinc-800 max-lg:overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
        {/* Viewport: só ref do hook (para wheel-zoom); pan é gerido pelo handleViewportMouseDown */}
        <div
          className="relative min-h-0 overflow-hidden bg-zinc-900"
          ref={viewportRef}
          style={{ cursor: viewportCursor }}
          onMouseDown={handleViewportMouseDown}
          aria-label="Canvas do editor"
        >
          <div
            className="absolute left-0 top-0 select-none"
            style={{
              width: image.width,
              height: image.height,
              ...zoomPan.transformStyle,
            }}
            onMouseDown={handleStageMouseDown}
          >
            <img
              src={image.src}
              alt={image.name}
              draggable={false}
              className="absolute inset-0 z-0 h-full w-full object-fill"
              style={imageStyle}
            />
            {state.bg === "faded" ? <div className="pointer-events-none absolute inset-0 z-10 bg-white/45" /> : null}

            <div className="absolute inset-0 z-20">
              {state.items.map((item) => (
                <BboxItem
                  key={item.id}
                  item={item}
                  bbox={draftBox?.id === item.id ? draftBox.bbox : item.bbox_2d}
                  selected={item.id === state.selectedId}
                  colorScheme={state.colorScheme}
                  image={image}
                  spaceHeldRef={spaceHeldRef}
                  onSelect={(id) => dispatch({ type: "SELECT", id })}
                  onMoveStart={(event) => {
                    // Se espaço segurado → cede pro pan (não faz stopPropagation)
                    if (spaceHeldRef.current) return;
                    if (event.button !== 0 || event.altKey) {
                      return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    dispatch({ type: "SELECT", id: item.id });
                    setDragState({
                      kind: "move",
                      id: item.id,
                      startClient: { x: event.clientX, y: event.clientY },
                      startBox: normToPx(item.bbox_2d, image.width, image.height),
                    });
                  }}
                  onResizeStart={(corner, event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    dispatch({ type: "SELECT", id: item.id });
                    setDragState({
                      kind: "resize",
                      id: item.id,
                      corner,
                      startClient: { x: event.clientX, y: event.clientY },
                      startBox: normToPx(item.bbox_2d, image.width, image.height),
                    });
                  }}
                />
              ))}

              {addDraft !== null ? (
                <div className="pointer-events-none absolute border-2 border-dashed border-cyan-300 bg-cyan-300/10" style={bboxStyle(addDraft)} />
              ) : null}
            </div>
          </div>

          <div className="pointer-events-none absolute bottom-4 left-4 rounded-md border border-zinc-700 bg-zinc-950/80 px-3 py-2 text-xs text-zinc-300">
            {state.items.length} caixas | zoom {Math.round(zoomPan.zoom * 100)}%
          </div>

          {tileHotkeysEnabled ? (
            <div className="pointer-events-none absolute bottom-4 right-4 rounded-md border border-zinc-700 bg-zinc-950/80 px-3 py-2 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-200">Atalhos:</span> Ctrl+Enter aprovar e proximo · [ e ] tile ant/prox · N novo box · Del apaga
            </div>
          ) : null}
        </div>

        <PropertiesPanel
          selectedItem={selectedItem}
          dispatch={dispatch}
          image={activeImage}
          onDelete={(id) => dispatch({ type: "DELETE", id })}
        />
      </div>
    </main>
  );
}

interface EditorToolbarProps {
  image: EditorImage;
  bg: EditorBg;
  colorScheme: EditorColorScheme;
  addMode: boolean;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  onBack: () => void;
  onSave?: () => void;
  onCorrigido?: () => void;
  showClose: boolean;
  onBg: (bg: EditorBg) => void;
  onScheme: (scheme: EditorColorScheme) => void;
  onToggleAdd: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onClose: () => void;
  closing: boolean;
}

function EditorToolbar({
  image,
  bg,
  colorScheme,
  addMode,
  canUndo,
  canRedo,
  zoom,
  onBack,
  onSave,
  onCorrigido,
  showClose,
  onBg,
  onScheme,
  onToggleAdd,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onFit,
  onClose,
  closing,
}: EditorToolbarProps) {
  return (
    <header className="flex h-auto min-h-16 flex-wrap items-center gap-3 gap-y-2 overflow-x-hidden bg-zinc-950 px-4 py-3">
      <button type="button" className="rounded-md border border-zinc-700 px-3 py-2 text-sm hover:border-cyan-400" onClick={onBack}>
        Voltar
      </button>

      <div className="min-w-0 basis-full lg:basis-0 lg:flex-1">
        <h1 className="truncate text-sm font-semibold text-zinc-100">{image.name}</h1>
        <p className="text-xs text-zinc-500">
          {image.width} x {image.height}px
        </p>
      </div>

      <ToolbarGroup>
        <button type="button" className={buttonClass(!canUndo)} disabled={!canUndo} onClick={onUndo}>
          Undo
        </button>
        <button type="button" className={buttonClass(!canRedo)} disabled={!canRedo} onClick={onRedo}>
          Redo
        </button>
      </ToolbarGroup>

      <ToolbarGroup>
        <button type="button" className={buttonClass()} onClick={onZoomOut}>
          -
        </button>
        <span className="w-14 text-center text-xs tabular-nums text-zinc-400">{Math.round(zoom * 100)}%</span>
        <button type="button" className={buttonClass()} onClick={onZoomIn}>
          +
        </button>
        <button type="button" className={buttonClass()} onClick={onFit}>
          Ajustar
        </button>
      </ToolbarGroup>

      <ToolbarGroup>
        <button type="button" className={toggleClass(bg === "gray")} onClick={() => onBg("gray")}>
          Cinza
        </button>
        <button type="button" className={toggleClass(bg === "color")} onClick={() => onBg("color")}>
          Cor
        </button>
        <button type="button" className={toggleClass(bg === "faded")} onClick={() => onBg("faded")}>
          Suave
        </button>
      </ToolbarGroup>

      <div className="flex shrink-0 items-center gap-2">
        <select
          className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-cyan-400"
          value={colorScheme}
          onChange={(event) => onScheme(event.currentTarget.value as EditorColorScheme)}
        >
          <option value="duct">Cor do duto</option>
          <option value="category">Categoria</option>
          <option value="mono">Mono</option>
        </select>

        <button type="button" className={toggleClass(addMode)} onClick={onToggleAdd}>
          Adicionar
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-2">
      {onSave !== undefined && (
        <button
          type="button"
          className="h-9 rounded-md border border-cyan-400 px-4 text-sm font-semibold text-cyan-300 hover:bg-cyan-950/40"
          onClick={onSave}
        >
          Salvar
        </button>
      )}

      {showClose && (
        <button
          type="button"
          className="h-9 rounded-md border border-zinc-700 px-3 text-sm text-zinc-400 hover:border-zinc-500 hover:text-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
          onClick={onClose}
          disabled={closing}
          title="Exporta o JSON + grava no Postgres"
        >
          {closing ? "Fechando..." : "Fechar gabarito"}
        </button>
      )}

        {onCorrigido !== undefined && (
        <button
          type="button"
          className="h-9 rounded-md bg-emerald-500 px-5 text-sm font-bold text-zinc-950 hover:bg-emerald-400"
          onClick={onCorrigido}
          title="Aprovar e abrir o proximo tile pendente"
        >
          Aprovar e proximo
        </button>
        )}
      </div>
    </header>
  );
}

function ToolbarGroup({ children }: { children: ReactNode }) {
  return <div className="flex shrink-0 items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900 p-1">{children}</div>;
}

interface BboxItemProps {
  item: Item;
  bbox: BBoxNorm;
  selected: boolean;
  colorScheme: EditorColorScheme;
  image: EditorImage;
  spaceHeldRef: RefObject<boolean>;
  onSelect: (id: string) => void;
  onMoveStart: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onResizeStart: (corner: ResizeCorner, event: ReactMouseEvent<HTMLButtonElement>) => void;
}

function BboxItem({ item, bbox, selected, colorScheme, image, spaceHeldRef, onSelect, onMoveStart, onResizeStart }: BboxItemProps) {
  const color = boxColor(item, colorScheme);
  const style = boxStyle(bbox, color, selected, item.ambiguous, item.status);
  const isTiny = isSmallBox(bbox, image);

  return (
    <div
      role="button"
      tabIndex={0}
      className="absolute rounded-[2px] text-left outline-none"
      style={style}
      title={item.text || item.id}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(item.id);
      }}
      onMouseDown={(event) => {
        // Se espaço segurado → não faz stopPropagation; o pan assume no viewport
        if (spaceHeldRef.current) return;
        onMoveStart(event);
      }}
    >
      <span
        className={[
          "absolute left-0 top-0 max-w-[220px] translate-y-[-100%] truncate rounded-t-sm px-1.5 py-0.5 text-[11px] font-semibold leading-4",
          selected ? "bg-cyan-300 text-zinc-950" : "bg-zinc-950/85 text-zinc-50",
          isTiny ? "min-w-10" : "",
        ].join(" ")}
      >
        {item.ambiguous ? "? " : ""}
        {item.text || "sem texto"}
      </span>

      {selected ? (
        <>
          {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as ResizeCorner[]).map((corner) => (
            <button
              key={corner}
              type="button"
              className={`absolute h-3 w-3 rounded-sm border border-zinc-950 bg-cyan-300 ${handlePositionClass(corner)}`}
              aria-label={`Redimensionar ${corner}`}
              onMouseDown={(event) => onResizeStart(corner, event)}
            />
          ))}
        </>
      ) : null}
    </div>
  );
}

interface PropertiesPanelProps {
  selectedItem: Item | null;
  dispatch: Dispatch<EditorAction>;
  image: EditorImage;
  onDelete: (id: string) => void;
}

function PropertiesPanel({ selectedItem, dispatch, image, onDelete }: PropertiesPanelProps) {
  const [textDraft, setTextDraft] = useState("");
  const [corDraft, setCorDraft] = useState("");
  const [categoryDraft, setCategoryDraft] = useState("");
  const skipTextCommit = useRef(false);

  useEffect(() => {
    setTextDraft(selectedItem?.text ?? "");
    setCorDraft(selectedItem?.cor ?? "");
    setCategoryDraft(selectedItem?.categoria ?? "");
  }, [selectedItem?.id, selectedItem?.text, selectedItem?.cor, selectedItem?.categoria]);

  if (selectedItem === null) {
    return (
      <aside className="min-h-0 border-l border-zinc-800 bg-zinc-950 p-5">
        <h2 className="text-sm font-semibold text-zinc-100">Propriedades</h2>
        <p className="mt-4 text-sm leading-6 text-zinc-400">Selecione uma caixa na planta para editar campos e coordenadas.</p>
      </aside>
    );
  }

  function commitText() {
    if (skipTextCommit.current) {
      skipTextCommit.current = false;
      return;
    }
    if (selectedItem === null || textDraft === selectedItem.text) {
      return;
    }
    dispatch({ type: "EDIT_FIELD", id: selectedItem.id, field: "text", value: textDraft });
  }

  function commitCor() {
    if (selectedItem === null) {
      return;
    }
    commitCorValue(corDraft);
  }

  function commitCorValue(raw: string) {
    if (selectedItem === null) {
      return;
    }
    const value = normalizeNullable(raw);
    if (value !== selectedItem.cor) {
      dispatch({ type: "EDIT_FIELD", id: selectedItem.id, field: "cor", value });
    }
  }

  function commitCategory() {
    if (selectedItem === null) {
      return;
    }
    commitCategoryValue(categoryDraft);
  }

  function commitCategoryValue(raw: string) {
    if (selectedItem === null) {
      return;
    }
    const value = normalizeNullable(raw);
    if (value !== selectedItem.categoria) {
      dispatch({ type: "EDIT_FIELD", id: selectedItem.id, field: "categoria", value });
    }
  }

  return (
    <aside className="min-h-0 overflow-auto border-l border-zinc-800 bg-zinc-950 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-zinc-100">Propriedades</h2>
          <p className="mt-1 text-xs text-zinc-500">{selectedItem.id}</p>
        </div>
        <StatusBadge status={selectedItem.status} />
      </div>

      <div className="mt-5 space-y-4">
        <label className="block">
          <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">Texto</span>
          <input
            className="mt-1 h-10 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 outline-none focus:border-cyan-400"
            value={textDraft}
            onChange={(event) => setTextDraft(event.currentTarget.value)}
            onBlur={commitText}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                commitText();
                event.currentTarget.blur();
              }
              if (event.key === "Escape") {
                skipTextCommit.current = true;
                setTextDraft(selectedItem.text);
                event.currentTarget.blur();
              }
            }}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">Tipo</span>
            <select
              className="mt-1 h-10 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100 outline-none focus:border-cyan-400"
              value={selectedItem.type}
              onChange={(event) =>
                dispatch({ type: "EDIT_FIELD", id: selectedItem.id, field: "type", value: event.currentTarget.value as ItemType })
              }
            >
              <option value="rectangular">Retangular</option>
              <option value="circular">Circular</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">Status</span>
            <select
              className="mt-1 h-10 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100 outline-none focus:border-cyan-400"
              value={selectedItem.status}
              onChange={(event) => dispatch({ type: "SET_STATUS", id: selectedItem.id, status: event.currentTarget.value as ItemStatus })}
            >
              <option value="ia">IA</option>
              <option value="confirmado">Confirmado</option>
              <option value="corrigido">Corrigido</option>
              <option value="novo">Novo</option>
            </select>
          </label>
        </div>

        <EditableOption
          label="Cor"
          value={corDraft}
          options={colorOptions}
          onChange={setCorDraft}
          onCommit={commitCor}
          onCommitValue={commitCorValue}
        />

        <EditableOption
          label="Categoria"
          value={categoryDraft}
          options={categoryOptions}
          onChange={setCategoryDraft}
          onCommit={commitCategory}
          onCommitValue={commitCategoryValue}
        />

        <label className="flex items-center gap-3 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-3 text-sm text-zinc-200">
          <input
            type="checkbox"
            className="h-4 w-4 accent-cyan-400"
            checked={selectedItem.ambiguous}
            onChange={() => dispatch({ type: "TOGGLE_AMBIGUOUS", id: selectedItem.id })}
          />
          Ambiguo
        </label>

        <section className="rounded-md border border-zinc-800 bg-zinc-900 p-4">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">BBox 0-1000</h3>
          <BboxNumericEditor
            bbox={selectedItem.bbox_2d}
            onCommit={(bbox) => dispatch({ type: "RESIZE", id: selectedItem.id, bbox_2d: bbox })}
          />
          <p className="mt-3 text-xs text-zinc-500">
            {Math.round(normWidth(selectedItem.bbox_2d, image.width))} x {Math.round(normHeight(selectedItem.bbox_2d, image.height))}px
          </p>
        </section>

        <button
          type="button"
          className="h-10 w-full rounded-md border border-red-400/40 bg-red-950/30 px-3 text-sm font-semibold text-red-200 hover:bg-red-950/60"
          onClick={() => onDelete(selectedItem.id)}
        >
          Apagar caixa
        </button>
      </div>
    </aside>
  );
}

interface EditableOptionProps {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onCommit: () => void;
  onCommitValue: (value: string) => void;
}

function EditableOption({ label, value, options, onChange, onCommit, onCommitValue }: EditableOptionProps) {
  return (
    <div>
      <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</span>
      <div className="mt-1 grid grid-cols-[120px_minmax(0,1fr)] gap-2">
        <select
          className="h-10 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100 outline-none focus:border-cyan-400"
          value={options.includes(value) ? value : ""}
          onChange={(event) => {
            const next = event.currentTarget.value;
            onChange(next);
            onCommitValue(next);
          }}
        >
          {options.map((option) => (
            <option key={option || "empty"} value={option}>
              {option || "Nulo"}
            </option>
          ))}
        </select>
        <input
          className="h-10 min-w-0 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 outline-none focus:border-cyan-400"
          value={value}
          placeholder="livre"
          onChange={(event) => onChange(event.currentTarget.value)}
          onBlur={onCommit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              onCommit();
              event.currentTarget.blur();
            }
          }}
        />
      </div>
    </div>
  );
}

function bboxForDrag(drag: Extract<DragState, { kind: "move" | "resize" }>, clientX: number, clientY: number, image: EditorImage, zoom: number): BBoxNorm {
  const dx = (clientX - drag.startClient.x) / zoom;
  const dy = (clientY - drag.startClient.y) / zoom;
  if (drag.kind === "move") {
    return moveBBox(drag.startBox, dx, dy, image);
  }
  return resizeBBox(drag.startBox, drag.corner, dx, dy, image);
}

function moveBBox(startBox: PixelBox, dx: number, dy: number, image: EditorImage): BBoxNorm {
  const [x0, y0, x1, y1] = startBox;
  const width = x1 - x0;
  const height = y1 - y0;
  const nextX0 = clamp(x0 + dx, 0, image.width - width);
  const nextY0 = clamp(y0 + dy, 0, image.height - height);
  return pxToNorm(nextX0, nextY0, nextX0 + width, nextY0 + height, image.width, image.height);
}

function resizeBBox(startBox: PixelBox, corner: ResizeCorner, dx: number, dy: number, image: EditorImage): BBoxNorm {
  let [x0, y0, x1, y1] = startBox;
  if (corner.includes("w")) {
    x0 += dx;
  } else if (corner.includes("e")) {
    x1 += dx;
  }
  if (corner.includes("n")) {
    y0 += dy;
  } else if (corner.includes("s")) {
    y1 += dy;
  }

  x0 = clamp(x0, 0, image.width);
  x1 = clamp(x1, 0, image.width);
  y0 = clamp(y0, 0, image.height);
  y1 = clamp(y1, 0, image.height);

  if (x1 - x0 < minBoxPx) {
    if (corner.includes("w")) {
      x0 = Math.max(0, x1 - minBoxPx);
    } else {
      x1 = Math.min(image.width, x0 + minBoxPx);
    }
  }
  if (y1 - y0 < minBoxPx) {
    if (corner.includes("n")) {
      y0 = Math.max(0, y1 - minBoxPx);
    } else {
      y1 = Math.min(image.height, y0 + minBoxPx);
    }
  }

  return pxToNorm(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1), image.width, image.height);
}

function clientToImagePoint(clientX: number, clientY: number, image: EditorImage, zoomPan: ReturnType<typeof useImageZoomPan>): Point {
  const viewport = zoomPan.containerProps.ref.current;
  if (viewport === null) {
    return { x: 0, y: 0 };
  }

  const rect = viewport.getBoundingClientRect();
  return {
    x: clamp((clientX - rect.left - zoomPan.pan.x) / zoomPan.zoom, 0, image.width),
    y: clamp((clientY - rect.top - zoomPan.pan.y) / zoomPan.zoom, 0, image.height),
  };
}

function addBBoxFromPoints(start: Point, end: Point, image: EditorImage): BBoxNorm {
  const x0 = Math.min(start.x, end.x);
  const y0 = Math.min(start.y, end.y);
  const x1 = Math.max(start.x, end.x);
  const y1 = Math.max(start.y, end.y);
  return pxToNorm(x0, y0, x1, y1, image.width, image.height);
}

function isUsableBBox(bbox: BBoxNorm, image: EditorImage): boolean {
  const [x0, y0, x1, y1] = normToPx(bbox, image.width, image.height);
  return x1 - x0 >= minBoxPx && y1 - y0 >= minBoxPx;
}

function newItem(bbox: BBoxNorm): Item {
  return {
    id: randomId(),
    text: "",
    type: "rectangular",
    cor: null,
    categoria: null,
    ambiguous: false,
    status: "novo",
    bbox_2d: bbox,
  };
}

function randomId(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function boxStyle(bbox: BBoxNorm, color: string, selected: boolean, ambiguous: boolean, status: ItemStatus): CSSProperties {
  const isAiPending = status === "ia";
  const borderColor = selected ? "#f8fafc" : isAiPending ? "#f59e0b" : ambiguous ? "#facc15" : color;
  const borderStyle = isAiPending || ambiguous ? "dashed" : "solid";
  const shadowColor = isAiPending ? "#f59e0b" : ambiguous ? "#facc15" : "#22d3ee";

  return {
    ...bboxStyle(bbox),
    border: `2px ${borderStyle} ${borderColor}`,
    backgroundColor: isAiPending ? "rgba(245, 158, 11, 0.16)" : `${color}22`,
    boxShadow: selected
      ? `0 0 0 2px #0f172a, 0 0 0 5px ${shadowColor}`
      : isAiPending
        ? "0 0 0 2px rgba(245, 158, 11, 0.30)"
        : ambiguous
        ? "0 0 0 2px rgba(250, 204, 21, 0.35)"
        : "none",
    cursor: "move",
  };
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

function boxColor(item: Item, scheme: EditorColorScheme): string {
  if (scheme === "mono") {
    return "#22d3ee";
  }
  if (scheme === "category") {
    return mapColor(item.categoria, categoryColors, "#f59e0b");
  }
  return mapColor(item.cor, ductColors, "#22d3ee");
}

function mapColor(value: string | null, map: Record<string, string>, fallback: string): string {
  if (value === null || value.trim() === "") {
    return fallback;
  }
  const key = value.trim().toLowerCase();
  return map[key] ?? fallback;
}

function getImageStyle(bg: EditorBg): CSSProperties {
  if (bg === "gray") {
    return { filter: "grayscale(1)" };
  }
  if (bg === "faded") {
    return { opacity: 0.45 };
  }
  return {};
}

function handlePositionClass(corner: ResizeCorner): string {
  if (corner === "nw") {
    return "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize";
  }
  if (corner === "n") {
    return "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize";
  }
  if (corner === "ne") {
    return "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize";
  }
  if (corner === "e") {
    return "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize";
  }
  if (corner === "s") {
    return "bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 cursor-ns-resize";
  }
  if (corner === "sw") {
    return "bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize";
  }
  if (corner === "w") {
    return "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize";
  }
  return "bottom-0 right-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize";
}

function buttonClass(disabled = false): string {
  return [
    "h-8 rounded px-2 text-sm",
    disabled ? "cursor-not-allowed text-zinc-600" : "text-zinc-200 hover:bg-zinc-800 hover:text-zinc-50",
  ].join(" ");
}

function toggleClass(active: boolean): string {
  return [
    "h-9 rounded-md border px-3 text-sm font-medium",
    active
      ? "border-cyan-300 bg-cyan-300 text-zinc-950"
      : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-cyan-400",
  ].join(" ");
}

function StatusBadge({ status }: { status: ItemStatus }) {
  const tone: Record<ItemStatus, string> = {
    ia: "border-zinc-600 text-zinc-300",
    confirmado: "border-emerald-400/50 text-emerald-300",
    corrigido: "border-cyan-400/50 text-cyan-300",
    novo: "border-amber-400/50 text-amber-300",
  };
  return <span className={`rounded-full border px-2 py-1 text-xs font-semibold ${tone[status]}`}>{status}</span>;
}

function normalizeNullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function normWidth(bbox: BBoxNorm, imageWidth: number): number {
  return ((bbox[3] - bbox[1]) / 1000) * imageWidth;
}

function normHeight(bbox: BBoxNorm, imageHeight: number): number {
  return ((bbox[2] - bbox[0]) / 1000) * imageHeight;
}

function isSmallBox(bbox: BBoxNorm, image: EditorImage): boolean {
  return normWidth(bbox, image.width) < 26 || normHeight(bbox, image.height) < 18;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable;
}
