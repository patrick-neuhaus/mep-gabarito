import { useEffect, useMemo, useReducer, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  deleteDataset,
  downloadDatasetExport,
  getDataset,
  getDatasets,
  getTile,
  patchTileGabarito,
  premarkTile,
  tileImageUrl,
  uploadDataset,
  type DatasetOut,
  type DatasetTiles,
  type TileDetail,
  type TileSummary,
} from "../../api/compare";
import type { Item } from "../../lib/parse";
import { toDataset, toDatasets, toTile, type Route } from "../../lib/routes";
import { Editor } from "../editor/Editor";
import { editorReducer, initialEditorState, itemsEqual } from "../editor/state";

interface CompareScreenProps {
  route: Route;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
}

interface ProductionCounts {
  total: number;
  vazio: number;
  pre_marcado: number;
  revisado: number;
}

interface DatasetProductionState {
  loading: boolean;
  counts: ProductionCounts | null;
  error: string | null;
}

interface NewDatasetValues {
  name: string;
  side: number;
  overlap: number;
  image: File;
  legend: File;
}

interface RowGroup {
  row: number;
  tiles: TileSummary[];
}

export function CompareScreen({ route, navigate }: CompareScreenProps) {
  const [datasets, setDatasets] = useState<DatasetOut[]>([]);
  const [datasetProduction, setDatasetProduction] = useState<Record<string, DatasetProductionState>>({});
  const [datasetPayload, setDatasetPayload] = useState<DatasetTiles | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [loadingDatasets, setLoadingDatasets] = useState(true);
  const [loadingTiles, setLoadingTiles] = useState(false);
  const [creatingDataset, setCreatingDataset] = useState(false);
  const [deletingDataset, setDeletingDataset] = useState(false);
  const [exportingDataset, setExportingDataset] = useState(false);
  const [premarkingDataset, setPremarkingDataset] = useState(false);
  const [premarkProgress, setPremarkProgress] = useState<string | null>(null);
  const [premarkLog, setPremarkLog] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [datasetListVersion, setDatasetListVersion] = useState(0);
  const [datasetReloadVersion, setDatasetReloadVersion] = useState(0);
  const selectedDatasetName = route.name === "dataset" || route.name === "tile" ? route.dataset : null;
  const selectedTile = route.name === "tile" ? { row: route.row, col: route.col } : null;

  useEffect(() => {
    let cancelled = false;

    async function loadDatasets() {
      setLoadingDatasets(true);
      setError(null);
      try {
        const nextDatasets = await getDatasets();
        if (!cancelled) {
          setDatasets(nextDatasets);
        }
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Erro ao carregar datasets."));
        }
      } finally {
        if (!cancelled) {
          setLoadingDatasets(false);
        }
      }
    }

    void loadDatasets();
    return () => {
      cancelled = true;
    };
  }, [datasetListVersion]);

  useEffect(() => {
    let cancelled = false;
    setDatasetProduction(
      Object.fromEntries(
        datasets.map((dataset) => [
          dataset.name,
          { loading: dataset.tile_count > 0, counts: dataset.tile_count === 0 ? emptyCounts() : null, error: null },
        ]),
      ),
    );

    async function loadProduction(dataset: DatasetOut) {
      if (dataset.tile_count === 0) {
        return;
      }
      try {
        const payload = await getDataset(dataset.name);
        if (cancelled) return;
        setDatasetProduction((current) => ({
          ...current,
          [dataset.name]: { loading: false, counts: countProduction(payload.tiles), error: null },
        }));
      } catch (err) {
        if (cancelled) return;
        setDatasetProduction((current) => ({
          ...current,
          [dataset.name]: { loading: false, counts: null, error: errorMessage(err, "Erro no status.") },
        }));
      }
    }

    void Promise.all(datasets.map(loadProduction));
    return () => {
      cancelled = true;
    };
  }, [datasets, datasetReloadVersion]);

  useEffect(() => {
    if (
      (route.name === "dataset" || route.name === "tile") &&
      datasets.length > 0 &&
      selectedDatasetName !== null &&
      !datasets.some((dataset) => dataset.name === selectedDatasetName)
    ) {
      navigate(toDatasets(), { replace: true });
    }
  }, [datasets, navigate, route.name, selectedDatasetName]);

  useEffect(() => {
    if (selectedDatasetName === null) {
      setDatasetPayload(null);
      return;
    }

    let cancelled = false;
    const datasetName = selectedDatasetName;

    async function loadDataset() {
      setLoadingTiles(true);
      setError(null);
      try {
        const payload = await getDataset(datasetName);
        if (cancelled) return;
        setDatasetPayload({
          dataset: payload.dataset,
          tiles: [...payload.tiles].sort(compareTileSummary),
        });
      } catch (err) {
        if (!cancelled) {
          setDatasetPayload(null);
          setError(errorMessage(err, "Erro ao carregar dataset."));
        }
      } finally {
        if (!cancelled) {
          setLoadingTiles(false);
        }
      }
    }

    void loadDataset();
    return () => {
      cancelled = true;
    };
  }, [selectedDatasetName, datasetReloadVersion]);

  useEffect(() => {
    if (
      route.name === "tile" &&
      selectedDatasetName !== null &&
      datasetPayload !== null &&
      !loadingTiles &&
      !datasetPayload.tiles.some((tile) => tile.row === route.row && tile.col === route.col)
    ) {
      navigate(toDataset(selectedDatasetName), { replace: true });
    }
  }, [datasetPayload, loadingTiles, navigate, route, selectedDatasetName]);

  const production = useMemo(() => countProduction(datasetPayload?.tiles ?? []), [datasetPayload?.tiles]);
  const groups = useMemo(() => groupByRow(datasetPayload?.tiles ?? []), [datasetPayload?.tiles]);
  const firstPendingTile = useMemo(() => findFirstPendingTile(datasetPayload?.tiles ?? []), [datasetPayload?.tiles]);

  async function handleCreateDataset(values: NewDatasetValues) {
    setCreatingDataset(true);
    setUploadProgress("Enviando planta e cortando tiles...");
    setError(null);
    try {
      const dataset = await uploadDataset({
        name: values.name,
        tile_side: values.side,
        overlap: values.overlap,
        image: values.image,
        legend: values.legend,
      });
      setUploadProgress("Dataset criado.");
      setShowCreateForm(false);
      navigate(toDataset(dataset.name));
      setDatasetListVersion((version) => version + 1);
    } catch (err) {
      setError(errorMessage(err, "Erro ao criar dataset por upload."));
      setUploadProgress(null);
    } finally {
      setCreatingDataset(false);
    }
  }

  async function handleDeleteDataset() {
    if (datasetPayload === null || deletingDataset) {
      return;
    }

    const datasetName = datasetPayload.dataset.name;
    const confirmed = window.confirm(`Apagar o dataset "${datasetName}" e todos os tiles?`);
    if (!confirmed) {
      return;
    }

    setDeletingDataset(true);
    setError(null);
    try {
      await deleteDataset(datasetName);
      navigate(toDatasets());
      setDatasetPayload(null);
      setDatasetListVersion((version) => version + 1);
    } catch (err) {
      setError(errorMessage(err, "Erro ao apagar dataset."));
    } finally {
      setDeletingDataset(false);
    }
  }

  async function handleExportDataset() {
    if (datasetPayload === null || exportingDataset) {
      return;
    }

    const datasetName = datasetPayload.dataset.name;
    setExportingDataset(true);
    setError(null);
    try {
      const blob = await downloadDatasetExport(datasetName);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${datasetName}-export.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorMessage(err, "Erro ao exportar planta."));
    } finally {
      setExportingDataset(false);
    }
  }

  async function handlePremarkDataset() {
    if (datasetPayload === null || premarkingDataset) {
      return;
    }

    const emptyTiles = datasetPayload.tiles
      .filter((tile) => tile.status === "vazio")
      .sort(compareTileSummary);

    if (emptyTiles.length === 0) {
      setPremarkProgress("Nenhum tile vazio para pre-marcar.");
      return;
    }

    const datasetName = datasetPayload.dataset.name;
    let errors = 0;
    setPremarkingDataset(true);
    setPremarkProgress(`0 de ${emptyTiles.length}`);
    setPremarkLog([]);
    setError(null);

    for (let index = 0; index < emptyTiles.length; index += 1) {
      const tile = emptyTiles[index];
      const label = `r${tile.row}c${tile.col}`;
      setPremarkProgress(`Pre-marcando ${index + 1}/${emptyTiles.length} (${label})...`);
      try {
        const detail = await premarkTile(datasetName, tile.row, tile.col);
        // update incremental: o card/contador viram amarelo NA HORA (nao so no fim)
        applyPremarkResult(tile.row, tile.col, detail);
        const line = `${label}: ${detail.gabarito_items.length} dutos`;
        console.info(`[premark] ${line}`);
        setPremarkLog((prev) => [...prev, line].slice(-50));
      } catch (err) {
        errors += 1;
        const msg = errorMessage(err, "falha");
        console.error(`[premark] ${label}: ${msg}`);
        setPremarkLog((prev) => [...prev, `${label}: ERRO — ${msg}`].slice(-50));
      }
    }

    setPremarkProgress(
      errors === 0
        ? `Concluido: ${emptyTiles.length} tile(s) pre-marcado(s).`
        : `Concluido: ${emptyTiles.length - errors}/${emptyTiles.length} ok, ${errors} erro(s) — veja o log abaixo.`,
    );
    if (errors > 0) {
      setError(`${errors} tile(s) falharam na pre-marca; a fila continuou nos demais.`);
    }
    setPremarkingDataset(false);
  }

  // Atualiza status/contagem do tile pre-marcado localmente (sem refetch/flash).
  function applyPremarkResult(premarkRow: number, premarkCol: number, detail: TileDetail) {
    const status = deriveTileStatus(detail.gabarito_items);
    setDatasetPayload((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            tiles: prev.tiles.map((tile) =>
              tile.row === premarkRow && tile.col === premarkCol
                ? { ...tile, status, gabarito_count: detail.gabarito_items.length }
                : tile,
            ),
          },
    );
  }

  function openCreateForm() {
    setUploadProgress(null);
    setShowCreateForm(true);
  }

  function closeCreateForm() {
    setUploadProgress(null);
    setShowCreateForm(false);
  }

  function handleTileSaved() {
    setDatasetReloadVersion((version) => version + 1);
  }

  // Atualiza o status do tile aprovado localmente (sem refetch) — evita o reload
  // que causava a "cara de F5" e a corrida com a navegacao no loop de revisao.
  function handleTileApproved(approvedRow: number, approvedCol: number) {
    setDatasetPayload((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            tiles: prev.tiles.map((tile) =>
              tile.row === approvedRow && tile.col === approvedCol ? { ...tile, status: "revisado" } : tile,
            ),
          },
    );
  }

  if (selectedDatasetName !== null && selectedTile !== null) {
    return (
      <TileEditor
        datasetName={selectedDatasetName}
        row={selectedTile.row}
        col={selectedTile.col}
        tiles={datasetPayload?.tiles ?? []}
        onBack={() => navigate(toDataset(selectedDatasetName))}
        onSaved={handleTileSaved}
        onApproved={handleTileApproved}
        onOpenTile={(row, col) => navigate(toTile(selectedDatasetName, row, col))}
      />
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-50">
      <div className="mx-auto w-full max-w-screen-2xl px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            {selectedDatasetName !== null ? (
              <button
                type="button"
                className="mb-3 rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:border-zinc-500 hover:text-zinc-50"
                onClick={() => navigate(toDatasets())}
              >
                Voltar
              </button>
            ) : null}
            <p className="text-sm font-medium uppercase text-cyan-300">mep-gabarito</p>
            <h1 className="mt-2 truncate text-3xl font-semibold">
              {datasetPayload === null ? "Datasets" : datasetPayload.dataset.name}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              {datasetPayload === null ? "Fabrica de gabaritos MEP a partir de planta, legenda e revisao tile a tile." : datasetContext(datasetPayload.dataset)}
            </p>
          </div>

          {selectedDatasetName === null ? (
            <button
              type="button"
              className="h-10 rounded-md bg-cyan-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-cyan-300"
              onClick={() => (showCreateForm ? closeCreateForm() : openCreateForm())}
            >
              Upload dataset
            </button>
          ) : (
            <button
              type="button"
              className="h-10 rounded-md border border-red-500/60 px-4 text-sm font-semibold text-red-300 hover:bg-red-950/40 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={deletingDataset}
              onClick={() => void handleDeleteDataset()}
            >
              {deletingDataset ? "Apagando..." : "Apagar dataset"}
            </button>
          )}
        </header>

        {error !== null ? <ErrorPanel message={error} /> : null}

        {selectedDatasetName === null ? (
          <>
            {showCreateForm ? (
              <NewDatasetForm
                submitting={creatingDataset}
                progress={uploadProgress}
                onCancel={closeCreateForm}
                onSubmit={(values) => void handleCreateDataset(values)}
              />
            ) : null}

            {loadingDatasets ? (
              <LoadingPanel label="Carregando datasets..." />
            ) : (
              <DatasetLanding
                datasets={datasets}
                production={datasetProduction}
                onOpen={(name) => navigate(toDataset(name))}
                onCreate={openCreateForm}
              />
            )}
          </>
        ) : loadingTiles ? (
          <LoadingPanel label="Carregando tiles..." />
        ) : datasetPayload === null ? (
          <EmptyState onCreate={openCreateForm} />
        ) : (
          <>
            <ProductionPanel
              counts={production}
              dataset={datasetPayload.dataset}
              exporting={exportingDataset}
              premarking={premarkingDataset}
              premarkProgress={premarkProgress}
              premarkLog={premarkLog}
              onExport={() => void handleExportDataset()}
              onPremark={() => void handlePremarkDataset()}
              onReviewPending={() => {
                if (firstPendingTile !== null) {
                  navigate(toTile(datasetPayload.dataset.name, firstPendingTile.row, firstPendingTile.col));
                }
              }}
            />
            {datasetPayload.tiles.length === 0 ? (
              <EmptyDatasetCard />
            ) : (
              <TileGroups groups={groups} datasetName={datasetPayload.dataset.name} onOpen={(row, col) => navigate(toTile(datasetPayload.dataset.name, row, col))} />
            )}
          </>
        )}
      </div>
    </main>
  );
}

function TileEditor({
  datasetName,
  row,
  col,
  tiles,
  onBack,
  onSaved,
  onApproved,
  onOpenTile,
}: {
  datasetName: string;
  row: number;
  col: number;
  tiles: TileSummary[];
  onBack: () => void;
  onSaved: () => void;
  onApproved: (row: number, col: number) => void;
  onOpenTile: (row: number, col: number) => void;
}) {
  const [editorState, editorDispatch] = useReducer(editorReducer, initialEditorState);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const savedRef = useRef(false);
  const savedItemsRef = useRef<Item[] | null>(null);
  const sortedTiles = useMemo(() => [...tiles].sort(compareTileSummary), [tiles]);
  const previousTile = useMemo(() => findAdjacentTile(sortedTiles, row, col, -1), [col, row, sortedTiles]);
  const nextTile = useMemo(() => findAdjacentTile(sortedTiles, row, col, 1), [col, row, sortedTiles]);

  useEffect(() => {
    let cancelled = false;

    async function loadTile() {
      setLoading(true);
      setError(null);
      setSaveMsg(null);
      savedRef.current = false;
      savedItemsRef.current = null;
      try {
        const detail = await getTile(datasetName, row, col);
        if (cancelled) return;
        loadEditor(detail);
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Erro ao carregar tile."));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    function loadEditor(detail: TileDetail) {
      editorDispatch({
        type: "LOAD",
        image: {
          name: `${row}_${col}_gabarito.png`,
          width: detail.image_width,
          height: detail.image_height,
          src: tileImageUrl(datasetName, row, col),
        },
        items: detail.gabarito_items,
        source_items: detail.gabarito_items,
      });
      savedItemsRef.current = cloneItems(detail.gabarito_items);
    }

    void loadTile();
    return () => {
      cancelled = true;
    };
  }, [datasetName, row, col]);

  function handleBack() {
    if (hasUnsavedChanges(editorState.items, savedItemsRef.current) && !window.confirm("Descartar edicoes nao salvas deste tile?")) {
      return;
    }
    if (savedRef.current) {
      onSaved();
    }
    onBack();
  }

  function handleSave(items: Item[]) {
    setSaveMsg({ kind: "ok", text: "Salvando..." });
    patchTileGabarito(datasetName, row, col, items)
      .then((updated) => {
        savedRef.current = true;
        savedItemsRef.current = cloneItems(updated.gabarito_items);
        setSaveMsg({ kind: "ok", text: `Gabarito salvo no banco (${updated.gabarito_items.length} dutos).` });
      })
      .catch((err) => {
        setSaveMsg({ kind: "err", text: errorMessage(err, "Falha ao salvar.") });
      });
  }

  function handleApproveAndNext(items: Item[]) {
    const approvedItems = promoteIaItems(items);
    setSaveMsg({ kind: "ok", text: "Aprovando..." });
    patchTileGabarito(datasetName, row, col, approvedItems)
      .then((updated) => {
        savedRef.current = false;
        savedItemsRef.current = cloneItems(updated.gabarito_items);
        onApproved(row, col);
        const pending = findNextPendingTile(sortedTiles, row, col);
        if (pending === null) {
          onBack();
          return;
        }
        onOpenTile(pending.row, pending.col);
      })
      .catch((err) => {
        setSaveMsg({ kind: "err", text: errorMessage(err, "Falha ao aprovar.") });
      });
  }

  function openPreviousTile() {
    if (previousTile !== null) {
      onOpenTile(previousTile.row, previousTile.col);
    }
  }

  function openNextTile() {
    if (nextTile !== null) {
      onOpenTile(nextTile.row, nextTile.col);
    }
  }

  if (loading) {
    return (
      <main className="flex h-screen items-center justify-center bg-zinc-950 text-zinc-50">
        <p className="text-sm font-semibold text-zinc-300">Carregando editor...</p>
      </main>
    );
  }

  if (error !== null) {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-4 bg-zinc-950 px-6 text-zinc-50">
        <p className="max-w-xl text-center text-sm font-semibold text-red-200">{error}</p>
        <button
          type="button"
          className="h-10 rounded-md border border-zinc-700 px-4 text-sm font-semibold text-zinc-300 hover:border-zinc-500"
          onClick={onBack}
        >
          Voltar
        </button>
      </main>
    );
  }

  return (
    <div className="relative h-screen">
      <Editor
        state={editorState}
        dispatch={editorDispatch}
        onBack={handleBack}
        onSave={handleSave}
        onCorrigido={handleApproveAndNext}
        onPreviousTile={openPreviousTile}
        onNextTile={openNextTile}
        showClose={false}
      />
      {saveMsg !== null ? (
        <div
          className={[
            "pointer-events-none fixed left-1/2 top-3 z-50 -translate-x-1/2 rounded-md px-4 py-2 text-sm font-semibold shadow-lg",
            saveMsg.kind === "ok" ? "bg-emerald-500 text-zinc-950" : "bg-red-500 text-zinc-50",
          ].join(" ")}
          role="status"
        >
          {saveMsg.text}
        </div>
      ) : null}
    </div>
  );
}

function DatasetLanding({
  datasets,
  production,
  onOpen,
  onCreate,
}: {
  datasets: DatasetOut[];
  production: Record<string, DatasetProductionState>;
  onOpen: (name: string) => void;
  onCreate: () => void;
}) {
  if (datasets.length === 0) {
    return <EmptyState onCreate={onCreate} />;
  }

  return (
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {datasets.map((dataset) => (
        <DatasetCard key={dataset.name} dataset={dataset} production={production[dataset.name]} onOpen={() => onOpen(dataset.name)} />
      ))}
    </section>
  );
}

function DatasetCard({
  dataset,
  production,
  onOpen,
}: {
  dataset: DatasetOut;
  production: DatasetProductionState | undefined;
  onOpen: () => void;
}) {
  const counts = production?.counts ?? emptyCounts(dataset.tile_count);
  const preMarked = production?.loading === true ? "..." : production?.error !== null && production?.error !== undefined ? "erro" : counts.pre_marcado;
  const reviewed = production?.loading === true ? "..." : production?.error !== null && production?.error !== undefined ? "erro" : counts.revisado;

  return (
    <button
      type="button"
      className="min-h-44 rounded-lg border border-zinc-800 bg-zinc-900 p-4 text-left hover:border-cyan-400/70 hover:bg-zinc-900/80"
      onClick={onOpen}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xl font-semibold text-zinc-100" title={dataset.name}>
            {dataset.name}
          </p>
          <p className="mt-2 text-sm text-zinc-400">
            {dataset.tile_w}x{dataset.tile_h}px - overlap {dataset.overlap}px
          </p>
        </div>
        <span className="rounded-md border border-cyan-400/50 px-2 py-1 text-xs font-semibold text-cyan-300">
          dataset
        </span>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-2">
        <SmallStat label="Tiles" value={dataset.tile_count} />
        <SmallStat label="Pre-marcados" value={preMarked} tone="amber" />
        <SmallStat label="Revisados" value={reviewed} tone="emerald" />
        <SmallStat label="Lado" value={`${dataset.tile_w}px`} tone="cyan" />
      </div>
    </button>
  );
}

function NewDatasetForm({
  submitting,
  progress,
  onSubmit,
  onCancel,
}: {
  submitting: boolean;
  progress: string | null;
  onSubmit: (values: NewDatasetValues) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [side, setSide] = useState(1200);
  const [overlap, setOverlap] = useState(125);
  const [image, setImage] = useState<File | null>(null);
  const [legend, setLegend] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextImage = image;
    const nextLegend = legend;
    const validationError = validateDatasetFiles(nextImage, nextLegend);
    if (validationError !== null) {
      setLocalError(validationError);
      return;
    }
    if (nextImage === null || nextLegend === null) {
      return;
    }
    setLocalError(null);
    onSubmit({ name: name.trim(), side, overlap, image: nextImage, legend: nextLegend });
  }

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    setImage(file);
    setLocalError(validateDatasetFiles(file, legend));
  }

  function handleLegendChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    setLegend(file);
    setLocalError(validateDatasetFiles(image, file));
  }

  return (
    <form className="mb-6 rounded-lg border border-zinc-800 bg-zinc-900 p-4" onSubmit={handleSubmit}>
      <div className="grid gap-3 lg:grid-cols-[minmax(180px,1fr)_minmax(160px,220px)_minmax(160px,220px)_minmax(220px,1fr)_minmax(220px,1fr)_auto] lg:items-end">
        <label className="flex flex-col gap-1 text-sm text-zinc-300">
          Nome
          <input
            required
            disabled={submitting}
            className="h-10 rounded-md border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100 outline-none focus:border-cyan-400"
            placeholder="Amazon 14P"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-zinc-300">
          <span className="flex items-center justify-between gap-2">
            Lado
            <span className="text-xs text-zinc-500">{side}px</span>
          </span>
          <input
            required
            disabled={submitting}
            min={500}
            max={2000}
            step={25}
            type="range"
            className="h-10 accent-cyan-400"
            value={side}
            onChange={(event) => setSide(Number(event.currentTarget.value))}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-zinc-300">
          <span className="flex items-center justify-between gap-2">
            Overlap
            <span className="text-xs text-zinc-500">{overlap}px</span>
          </span>
          <input
            required
            disabled={submitting}
            min={50}
            max={200}
            step={5}
            type="range"
            className="h-10 accent-cyan-400"
            value={overlap}
            onChange={(event) => setOverlap(Number(event.currentTarget.value))}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-zinc-300">
          Planta PNG
          <input
            required
            disabled={submitting}
            accept="image/png"
            type="file"
            className="h-10 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-400 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-800 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-zinc-100 hover:file:bg-zinc-700"
            onChange={handleImageChange}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-zinc-300">
          Legenda JSON
          <input
            required
            disabled={submitting}
            accept="application/json,.json"
            type="file"
            className="h-10 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-400 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-800 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-zinc-100 hover:file:bg-zinc-700"
            onChange={handleLegendChange}
          />
        </label>
        <div className="flex gap-2">
          <button
            type="submit"
            className="h-10 rounded-md bg-cyan-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={submitting || localError !== null}
          >
            {submitting ? "Enviando..." : "Criar"}
          </button>
          <button
            type="button"
            className="h-10 rounded-md border border-zinc-700 px-4 text-sm font-semibold text-zinc-300 hover:border-zinc-500"
            disabled={submitting}
            onClick={onCancel}
          >
            Cancelar
          </button>
        </div>
      </div>
      {progress !== null ? <p className="mt-3 text-sm font-semibold text-cyan-200">{progress}</p> : null}
      {localError !== null ? <p className="mt-3 text-sm font-semibold text-red-200">{localError}</p> : null}
    </form>
  );
}

function ErrorPanel({ message }: { message: string }) {
  return (
    <div className="mb-6 rounded-lg border border-red-800 bg-red-950/40 p-4">
      <p className="text-sm font-semibold text-red-200">{message}</p>
    </div>
  );
}

function LoadingPanel({ label }: { label: string }) {
  return (
    <section className="flex min-h-72 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/60">
      <p className="text-sm font-semibold text-zinc-300">{label}</p>
    </section>
  );
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="flex min-h-72 flex-col items-center justify-center rounded-lg border-2 border-dashed border-zinc-700 bg-zinc-900/50 px-6 text-center">
      <div className="rounded-md border border-zinc-700 bg-zinc-900 p-4">
        <FactoryIcon />
      </div>
      <p className="mt-4 text-lg font-semibold text-zinc-100">Nenhum dataset encontrado</p>
      <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-400">
        Suba uma planta PNG e uma legenda JSON para criar o dataset e gerar os tiles automaticamente.
      </p>
      <button
        type="button"
        className="mt-5 h-10 rounded-md bg-cyan-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-cyan-300"
        onClick={onCreate}
      >
        Upload dataset
      </button>
    </section>
  );
}

function EmptyDatasetCard() {
  return (
    <section className="rounded-lg border-2 border-dashed border-zinc-700 bg-zinc-900/50 p-6">
      <p className="text-lg font-semibold text-zinc-100">Dataset sem tiles</p>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">
        Este dataset nao tem recortes. A Onda 1 mantem o fluxo principal via upload de planta e legenda.
      </p>
    </section>
  );
}

function ProductionPanel({
  counts,
  dataset,
  exporting,
  premarking,
  premarkProgress,
  premarkLog,
  onExport,
  onPremark,
  onReviewPending,
}: {
  counts: ProductionCounts;
  dataset: DatasetOut;
  exporting: boolean;
  premarking: boolean;
  premarkProgress: string | null;
  premarkLog: string[];
  onExport: () => void;
  onPremark: () => void;
  onReviewPending: () => void;
}) {
  const reviewedLabel = `${counts.revisado}/${counts.total}`;
  const progress = counts.total === 0 ? 0 : Math.round((counts.revisado / counts.total) * 100);
  const hasPending = counts.pre_marcado > 0;

  return (
    <section className="mb-6 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">{dataset.name}</h2>
          <p className="mt-1 text-sm text-zinc-400">{datasetContext(dataset)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="h-9 rounded-md border border-fuchsia-400/60 px-4 text-sm font-semibold text-fuchsia-200 hover:bg-fuchsia-950/40 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={premarking}
            onClick={onPremark}
          >
            {premarking ? "Pre-marcando..." : "Pre-marcar com IA"}
          </button>
          <button
            type="button"
            className="h-9 rounded-md border border-amber-400/70 px-4 text-sm font-semibold text-amber-200 hover:bg-amber-950/40 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!hasPending}
            onClick={onReviewPending}
          >
            Revisar pre-marcados
          </button>
          <button
            type="button"
            className="h-9 rounded-md bg-cyan-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={exporting}
            onClick={onExport}
          >
            {exporting ? "Exportando..." : "Exportar planta"}
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Tiles" value={counts.total.toString()} tone="cyan" />
        <Metric label="Vazios" value={counts.vazio.toString()} />
        <Metric label="Pre-marcados" value={counts.pre_marcado.toString()} tone="amber" />
        <Metric label="Revisados" value={reviewedLabel} tone="emerald" />
      </div>
      <div className="mt-4">
        <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-emerald-400" style={{ width: `${progress}%` }} />
        </div>
        <p className="mt-2 text-xs font-semibold uppercase text-zinc-500">{progress}% revisado</p>
      </div>
      {premarkProgress !== null ? <p className="mt-3 text-sm font-semibold text-fuchsia-200">{premarkProgress}</p> : null}
      {premarkLog.length > 0 ? (
        <div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950 p-2 font-mono text-xs leading-5 text-zinc-400">
          {premarkLog.map((line, index) => (
            <div key={index} className={line.includes("ERRO") ? "text-red-300" : ""}>
              {line}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Metric({
  label,
  value,
  tone = "zinc",
}: {
  label: string;
  value: string;
  tone?: "zinc" | "cyan" | "emerald" | "amber";
}) {
  const toneClass: Record<typeof tone, string> = {
    zinc: "text-zinc-50",
    cyan: "text-cyan-300",
    emerald: "text-emerald-300",
    amber: "text-amber-300",
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
      <p className="text-xs font-medium uppercase text-zinc-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${toneClass[tone]}`}>{value}</p>
    </div>
  );
}

function TileGroups({ groups, datasetName, onOpen }: { groups: RowGroup[]; datasetName: string; onOpen: (row: number, col: number) => void }) {
  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <section key={group.row}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-zinc-100">Linha {group.row}</h2>
            <span className="text-sm text-zinc-500">{group.tiles.length} tile(s)</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {group.tiles.map((tile) => (
              <TileCard key={`${tile.row}_${tile.col}`} datasetName={datasetName} tile={tile} onOpen={() => onOpen(tile.row, tile.col)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function TileCard({ datasetName, tile, onOpen }: { datasetName: string; tile: TileSummary; onOpen: () => void }) {
  const status = normalizeTileStatus(tile.status);

  return (
    <article className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
      {/* Preview do tile: triagem visual rapida. Grayscale casa com o app; lazy pra
          nao disparar 70 requests de imagem de uma vez; borda inferior = status. */}
      <button
        type="button"
        onClick={onOpen}
        title={`Abrir tile ${tile.row}_${tile.col}`}
        className={`relative block h-32 w-full overflow-hidden border-b-2 bg-zinc-950 ${thumbBorderClass(status)}`}
      >
        <img
          src={tileImageUrl(datasetName, tile.row, tile.col)}
          alt={`Tile ${tile.row} ${tile.col}`}
          loading="lazy"
          className="h-full w-full object-cover opacity-90"
          style={{ filter: "grayscale(1)" }}
        />
        <div className="absolute right-2 top-2">
          <StatusPill status={status} />
        </div>
      </button>

      <div className="p-4">
        <p className="truncate text-sm font-semibold text-zinc-100">
          Linha {tile.row} · Coluna {tile.col}
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          {tile.gabarito_count} dutos · {statusLabel(status)}
        </p>
        <button
          type="button"
          className="mt-3 h-9 w-full rounded-md bg-cyan-400 px-3 text-sm font-semibold text-zinc-950 hover:bg-cyan-300"
          onClick={onOpen}
        >
          Abrir editor
        </button>
      </div>
    </article>
  );
}

function thumbBorderClass(status: TileProductionStatus): string {
  if (status === "revisado") return "border-emerald-400/70";
  if (status === "pre_marcado") return "border-amber-400/70";
  return "border-zinc-700";
}

function StatusPill({ status }: { status: TileProductionStatus }) {
  const classes: Record<TileProductionStatus, string> = {
    vazio: "border-zinc-500/60 text-zinc-300",
    pre_marcado: "border-amber-400/70 text-amber-300",
    revisado: "border-emerald-400/70 text-emerald-300",
  };

  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${classes[status]}`}>
      {statusLabel(status)}
    </span>
  );
}

function SmallStat({
  label,
  value,
  tone = "zinc",
}: {
  label: string;
  value: number | string;
  tone?: "zinc" | "cyan" | "emerald" | "amber";
}) {
  const toneClass: Record<typeof tone, string> = {
    zinc: "text-zinc-100",
    cyan: "text-cyan-300",
    emerald: "text-emerald-300",
    amber: "text-amber-300",
  };

  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5">
      <p className="text-[11px] uppercase text-zinc-500">{label}</p>
      <p className={`text-sm font-semibold ${toneClass[tone]}`}>{value}</p>
    </div>
  );
}

type TileProductionStatus = "vazio" | "pre_marcado" | "revisado";

function normalizeTileStatus(status: string): TileProductionStatus {
  return status === "pre_marcado" || status === "revisado" ? status : "vazio";
}

function statusLabel(status: TileProductionStatus): string {
  if (status === "pre_marcado") {
    return "pre-marcado";
  }
  return status;
}

function statusTone(status: TileProductionStatus): "zinc" | "emerald" | "amber" {
  if (status === "revisado") {
    return "emerald";
  }
  if (status === "pre_marcado") {
    return "amber";
  }
  return "zinc";
}

function deriveTileStatus(items: Item[]): TileSummary["status"] {
  if (items.length === 0) return "vazio";
  return items.every((item) => item.status === "ia") ? "pre_marcado" : "revisado";
}

function countProduction(tiles: TileSummary[]): ProductionCounts {
  const counts = emptyCounts(tiles.length);
  for (const tile of tiles) {
    const status = normalizeTileStatus(tile.status);
    counts[status] += 1;
  }
  return counts;
}

function findFirstPendingTile(tiles: TileSummary[]): TileSummary | null {
  return [...tiles].sort(compareTileSummary).find(isPendingTile) ?? null;
}

function findNextPendingTile(tiles: TileSummary[], row: number, col: number): TileSummary | null {
  return [...tiles]
    .sort(compareTileSummary)
    .filter((tile) => compareTilePosition(tile, row, col) > 0)
    .find(isPendingTile) ?? null;
}

function findAdjacentTile(tiles: TileSummary[], row: number, col: number, direction: -1 | 1): TileSummary | null {
  const index = tiles.findIndex((tile) => tile.row === row && tile.col === col);
  if (index === -1) {
    return null;
  }
  return tiles[index + direction] ?? null;
}

function isPendingTile(tile: TileSummary): boolean {
  return normalizeTileStatus(tile.status) === "pre_marcado";
}

function compareTilePosition(tile: TileSummary, row: number, col: number): number {
  if (tile.row !== row) {
    return tile.row - row;
  }
  return tile.col - col;
}

function promoteIaItems(items: Item[]): Item[] {
  return items.map((item) => ({
    ...item,
    bbox_2d: [...item.bbox_2d],
    status: item.status === "ia" ? "confirmado" : item.status,
  }));
}

function hasUnsavedChanges(items: Item[], savedItems: Item[] | null): boolean {
  return savedItems !== null && !itemsEqual(items, savedItems);
}

function cloneItems(items: Item[]): Item[] {
  return items.map((item) => ({
    ...item,
    bbox_2d: [...item.bbox_2d],
  }));
}

function emptyCounts(total = 0): ProductionCounts {
  return {
    total,
    vazio: 0,
    pre_marcado: 0,
    revisado: 0,
  };
}

function groupByRow(tiles: TileSummary[]): RowGroup[] {
  const map = new Map<number, TileSummary[]>();
  for (const tile of tiles) {
    const bucket = map.get(tile.row) ?? [];
    bucket.push(tile);
    map.set(tile.row, bucket);
  }

  return Array.from(map.entries())
    .map(([row, rowTiles]) => ({ row, tiles: rowTiles.sort(compareTileSummary) }))
    .sort((a, b) => a.row - b.row);
}

function compareTileSummary(a: TileSummary, b: TileSummary): number {
  if (a.row !== b.row) {
    return a.row - b.row;
  }
  return a.col - b.col;
}

function datasetContext(dataset: DatasetOut): string {
  return `Planta ${dataset.planta ?? "-"} - ${dataset.andar ?? "-"} | tiles ${dataset.tile_w}x${dataset.tile_h} px | overlap ${dataset.overlap} px`;
}

function validateDatasetFiles(image: File | null, legend: File | null): string | null {
  if (image === null) {
    return "Selecione um PNG da planta.";
  }
  if (!isPngFile(image)) {
    return "O arquivo da planta precisa ser PNG.";
  }
  if (legend === null) {
    return "Selecione o JSON da legenda.";
  }
  if (!isJsonFile(legend)) {
    return "A legenda precisa ser um JSON.";
  }
  return null;
}

function isPngFile(file: File): boolean {
  return file.type === "image/png" || file.name.toLowerCase().endsWith(".png");
}

function isJsonFile(file: File): boolean {
  return file.type === "application/json" || file.name.toLowerCase().endsWith(".json");
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function FactoryIcon() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21h18" />
      <path d="M5 21V9l5 3V9l5 3V5h4v16" />
      <path d="M8 17h1" />
      <path d="M12 17h1" />
      <path d="M16 17h1" />
    </svg>
  );
}
