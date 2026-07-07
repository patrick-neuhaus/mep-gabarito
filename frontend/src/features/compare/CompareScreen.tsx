import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MutableRefObject,
} from "react";
import {
  deleteDataset,
  downloadDatasetExport,
  getDataset,
  getDatasets,
  getTile,
  premarkTile,
  uploadDataset,
  uploadTiles,
  type DatasetOut,
  type DatasetTiles,
  type TileDetail,
  type TileSummary,
  type UploadTileBody,
  type UploadTilesResult,
} from "../../api/compare";
import { compare, type CompareResult } from "../../lib/compare";
import { readImageSize } from "../../lib/image";
import { parseItems, type IgnoredItem, type Item } from "../../lib/parse";
import { toDataset, toDatasets, toTile, type Route } from "../../lib/routes";
import { CompareDetail } from "./CompareDetail";

interface CompareScreenProps {
  route: Route;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
}

interface CompareTile {
  summary: TileSummary;
  detail: TileDetail | null;
  result: CompareResult | null;
  error: string | null;
}

interface RowGroup {
  row: number;
  tiles: CompareTile[];
}

interface AggregateSummary {
  tiles: number;
  tilesWithIa: number;
  gabTotal: number;
  iaTotal: number;
  matched: number;
  missing: number;
  extra: number;
  pctAcerto: number;
}

interface DatasetScore {
  loading: boolean;
  pctAcerto: number | null;
  error: string | null;
}

interface NewDatasetValues {
  name: string;
  side: number;
  overlap: number;
  image: File;
  legend: File;
}

interface ImportWarning {
  fileName: string | null;
  message: string;
}

interface ImportTileEntry {
  row: number;
  col: number;
  png?: File;
  gabaritoJson?: File;
}

const GAB_PNG_RE = /^(?<row>\d+)_(?<col>\d+)_gabarito\.png$/i;
const GAB_JSON_RE = /^(?<row>\d+)_(?<col>\d+)_overlay_gabarito(?:.*)?\.json$/i;
const IA_JSON_RE = /^(?<row>\d+)_(?<col>\d+)_ia\.json$/i;
const DATASET_SCORE_CONCURRENCY = 3;
const UPLOAD_CHUNK = 20;

export function CompareScreen({ route, navigate }: CompareScreenProps) {
  const [datasets, setDatasets] = useState<DatasetOut[]>([]);
  const [datasetScores, setDatasetScores] = useState<Record<string, DatasetScore>>({});
  const [datasetPayload, setDatasetPayload] = useState<DatasetTiles | null>(null);
  const [tiles, setTiles] = useState<CompareTile[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showImporter, setShowImporter] = useState(false);
  const [loadingDatasets, setLoadingDatasets] = useState(true);
  const [loadingTiles, setLoadingTiles] = useState(false);
  const [creatingDataset, setCreatingDataset] = useState(false);
  const [deletingDataset, setDeletingDataset] = useState(false);
  const [exportingDataset, setExportingDataset] = useState(false);
  const [premarkingDataset, setPremarkingDataset] = useState(false);
  const [premarkProgress, setPremarkProgress] = useState<string | null>(null);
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
        if (cancelled) return;
        setDatasets(nextDatasets);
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
    const initialScores = Object.fromEntries(
      datasets.map((dataset) => [
        dataset.name,
        {
          loading: dataset.tile_count > 0,
          pctAcerto: dataset.tile_count === 0 ? 0 : null,
          error: null,
        } satisfies DatasetScore,
      ]),
    );
    setDatasetScores(initialScores);

    async function loadScore(dataset: DatasetOut) {
      if (dataset.tile_count === 0) {
        return;
      }
      try {
        const score = await loadDatasetAggregate(dataset.name);
        if (cancelled) return;
        setDatasetScores((current) => ({
          ...current,
          [dataset.name]: { loading: false, pctAcerto: score.pctAcerto, error: null },
        }));
      } catch (err) {
        if (cancelled) return;
        setDatasetScores((current) => ({
          ...current,
          [dataset.name]: { loading: false, pctAcerto: null, error: errorMessage(err, "Erro no placar.") },
        }));
      }
    }

    async function loadScores() {
      const pending = datasets.filter((dataset) => dataset.tile_count > 0);
      let nextIndex = 0;

      async function worker() {
        while (!cancelled) {
          const dataset = pending[nextIndex];
          nextIndex += 1;
          if (dataset === undefined) {
            return;
          }
          await loadScore(dataset);
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(DATASET_SCORE_CONCURRENCY, pending.length) }, () => worker()),
      );
    }

    void loadScores();

    return () => {
      cancelled = true;
    };
  }, [datasets]);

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
      setTiles([]);
      setShowImporter(false);
      return;
    }

    let cancelled = false;
    const datasetName = selectedDatasetName;

    async function loadDataset() {
      setLoadingTiles(true);
      setError(null);
      try {
        const payload = await getDataset(datasetName);
        const detailedTiles = await loadCompareTiles(datasetName, payload.tiles);

        if (cancelled) return;
        setDatasetPayload(payload);
        setTiles(detailedTiles.sort(compareTiles));
      } catch (err) {
        if (!cancelled) {
          setDatasetPayload(null);
          setTiles([]);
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
      !tiles.some((tile) => tile.summary.row === route.row && tile.summary.col === route.col)
    ) {
      navigate(toDataset(selectedDatasetName), { replace: true });
    }
  }, [datasetPayload, loadingTiles, navigate, route, selectedDatasetName, tiles]);

  const aggregate = useMemo(() => aggregateTiles(tiles), [tiles]);
  const groups = useMemo(() => groupByRow(tiles), [tiles]);
  const selected =
    selectedTile === null
      ? null
      : tiles.find((tile) => tile.summary.row === selectedTile.row && tile.summary.col === selectedTile.col) ?? null;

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

  function openCreateForm() {
    setUploadProgress(null);
    setShowCreateForm(true);
  }

  function closeCreateForm() {
    setUploadProgress(null);
    setShowCreateForm(false);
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
      setTiles([]);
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
      .filter((tile) => tile.gabarito_count === 0)
      .sort((a, b) => compareTilePosition(a.row, a.col, b.row, b.col));

    if (emptyTiles.length === 0) {
      setPremarkProgress("Nenhum tile vazio para pre-marcar.");
      return;
    }

    const datasetName = datasetPayload.dataset.name;
    let errors = 0;
    setPremarkingDataset(true);
    setPremarkProgress(`0 de ${emptyTiles.length}`);
    setError(null);

    for (let index = 0; index < emptyTiles.length; index += 1) {
      const tile = emptyTiles[index];
      setPremarkProgress(`${index + 1} de ${emptyTiles.length}`);
      try {
        await premarkTile(datasetName, tile.row, tile.col);
      } catch {
        errors += 1;
      }
    }

    setPremarkProgress(
      errors === 0
        ? `Concluido: ${emptyTiles.length} de ${emptyTiles.length}.`
        : `Concluido: ${emptyTiles.length} de ${emptyTiles.length}, ${errors} erro(s).`,
    );
    if (errors > 0) {
      setError(`${errors} tile(s) falharam na pre-marca; a fila continuou nos demais.`);
    }
    setPremarkingDataset(false);
    setDatasetReloadVersion((version) => version + 1);
    setDatasetListVersion((version) => version + 1);
  }

  function handleDatasetUploaded() {
    setDatasetReloadVersion((version) => version + 1);
    setDatasetListVersion((version) => version + 1);
  }

  if (selected !== null && selected.detail !== null && selected.result !== null && datasetPayload !== null) {
    return (
      <CompareDetail
        datasetName={datasetPayload.dataset.name}
        row={selected.detail.row}
        col={selected.detail.col}
        planta={datasetPayload.dataset.planta}
        andar={datasetPayload.dataset.andar}
        tile_w={datasetPayload.dataset.tile_w}
        tile_h={datasetPayload.dataset.tile_h}
        overlap={datasetPayload.dataset.overlap}
        imageWidth={selected.detail.image_width}
        imageHeight={selected.detail.image_height}
        gabaritoItems={selected.detail.gabarito_items}
        iaItems={selected.detail.ia_items ?? []}
        hasIa={selected.detail.ia_items !== null}
        result={selected.result}
        onBack={() => navigate(toDataset(datasetPayload.dataset.name))}
        onGabaritoSaved={() => setDatasetReloadVersion((version) => version + 1)}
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
              {datasetPayload === null ? "Pastas nomeadas para comparar gabarito e extracao IA." : datasetContext(datasetPayload.dataset)}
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
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="h-10 rounded-md border border-emerald-400/60 px-4 text-sm font-semibold text-emerald-300 hover:bg-emerald-950/40"
                onClick={() => setShowImporter((current) => !current)}
              >
                Importar tiles
              </button>
              <button
                type="button"
                className="h-10 rounded-md border border-red-500/60 px-4 text-sm font-semibold text-red-300 hover:bg-red-950/40 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={deletingDataset}
                onClick={() => void handleDeleteDataset()}
              >
                {deletingDataset ? "Apagando..." : "Apagar dataset"}
              </button>
            </div>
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
                scores={datasetScores}
                onOpen={(name) => navigate(toDataset(name))}
                onCreate={openCreateForm}
              />
            )}
          </>
        ) : loadingTiles ? (
          <LoadingPanel label="Carregando tiles e comparacoes..." />
        ) : datasetPayload === null ? (
          <EmptyState onCreate={openCreateForm} />
        ) : (
          <>
            {showImporter ? (
              <ImportTilesPanel dataset={datasetPayload.dataset} onUploaded={handleDatasetUploaded} />
            ) : null}
            <AggregatePanel
              aggregate={aggregate}
              dataset={datasetPayload.dataset}
              exporting={exportingDataset}
              premarking={premarkingDataset}
              premarkProgress={premarkProgress}
              onExport={() => void handleExportDataset()}
              onPremark={() => void handlePremarkDataset()}
            />
            {datasetPayload.tiles.length === 0 ? (
              <EmptyDatasetImportCard onImport={() => setShowImporter(true)} />
            ) : (
              <TileGroups groups={groups} onOpen={(row, col) => navigate(toTile(datasetPayload.dataset.name, row, col))} />
            )}
          </>
        )}
      </div>
    </main>
  );
}

function DatasetLanding({
  datasets,
  scores,
  onOpen,
  onCreate,
}: {
  datasets: DatasetOut[];
  scores: Record<string, DatasetScore>;
  onOpen: (name: string) => void;
  onCreate: () => void;
}) {
  if (datasets.length === 0) {
    return <EmptyState onCreate={onCreate} />;
  }

  return (
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {datasets.map((dataset) => (
        <DatasetCard key={dataset.name} dataset={dataset} score={scores[dataset.name]} onOpen={() => onOpen(dataset.name)} />
      ))}
    </section>
  );
}

function DatasetCard({ dataset, score, onOpen }: { dataset: DatasetOut; score: DatasetScore | undefined; onOpen: () => void }) {
  const accuracy =
    score?.loading === true
      ? "calculando"
      : score?.error !== null && score?.error !== undefined
        ? "erro"
        : dataset.tile_count === 0
          ? "sem tiles"
          : formatPct(score?.pctAcerto ?? 0);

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
          pasta
        </span>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-2">
        <SmallStat label="Tiles" value={dataset.tile_count} />
        <SmallStat label="Com IA" value={dataset.ia_count} tone="emerald" />
        <SmallStat label="Acerto" value={accuracy} tone="emerald" />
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

function ImportTilesPanel({ dataset, onUploaded }: { dataset: DatasetOut; onUploaded: () => void }) {
  const gabInputRef = useRef<HTMLInputElement | null>(null);
  const iaInputRef = useRef<HTMLInputElement | null>(null);
  const [gabFiles, setGabFiles] = useState<File[]>([]);
  const [iaFiles, setIaFiles] = useState<File[]>([]);
  const [warnings, setWarnings] = useState<ImportWarning[]>([]);
  const [result, setResult] = useState<UploadTilesResult | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    for (const input of [gabInputRef.current, iaInputRef.current]) {
      input?.setAttribute("webkitdirectory", "");
      input?.setAttribute("directory", "");
    }
  }, []);

  async function handleUpload() {
    if (gabFiles.length === 0) {
      setWarnings([{ fileName: null, message: "Selecione a pasta dos gabaritos antes de importar." }]);
      return;
    }

    setUploading(true);
    setResult(null);
    setWarnings([]);
    setProgress("Lendo arquivos...");
    try {
      const prepared = await prepareTilesForUpload(dataset, gabFiles, iaFiles, setProgress);
      setWarnings(prepared.warnings);
      if (prepared.tiles.length === 0) {
        setProgress("Nenhum tile valido para enviar.");
        return;
      }

      const uploadResult = await uploadTilesInChunks(dataset.name, prepared.tiles, setProgress);
      setResult(uploadResult);
      setProgress(`Importacao concluida: ${uploadResult.inserted} inserido(s), ${uploadResult.updated} atualizado(s).`);
      onUploaded();
    } catch (err) {
      setProgress(null);
      setWarnings([{ fileName: null, message: errorMessage(err, "Erro ao importar tiles.") }]);
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="mb-6 rounded-lg border border-emerald-500/40 bg-emerald-950/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-emerald-200">Importar tiles</h2>
          <div className="mt-3 rounded-md border border-zinc-800 bg-zinc-950 p-3 text-sm leading-6 text-zinc-300">
            <p className="font-semibold text-zinc-100">Exemplo de nomenclatura</p>
            <p>Gabarito: {"<linha>_<coluna>_gabarito.png"} + {"<linha>_<coluna>_overlay_gabarito.json"}</p>
            <p>IA: {"<linha>_<coluna>_ia.json"}</p>
            <p>Exemplo: 1_0_gabarito.png, 1_0_overlay_gabarito.json, 1_0_ia.json (linha 1, coluna 0)</p>
            <p>linha_coluna = posicao do recorte no grid 1200px com overlap 125.</p>
          </div>
        </div>
        <button
          type="button"
          className="h-10 rounded-md bg-emerald-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={uploading}
          onClick={() => void handleUpload()}
        >
          {uploading ? "Importando..." : "Importar selecionados"}
        </button>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <FolderInput
          refValue={gabInputRef}
          label="Pasta dos gabaritos (PNG + JSON)"
          fileCount={gabFiles.length}
          onChange={(files) => setGabFiles(files)}
        />
        <FolderInput
          refValue={iaInputRef}
          label="Pasta da extracao IA (JSON)"
          fileCount={iaFiles.length}
          onChange={(files) => setIaFiles(files)}
        />
      </div>

      {progress !== null ? <p className="mt-3 text-sm font-semibold text-emerald-200">{progress}</p> : null}
      {result !== null ? (
        <p className="mt-2 text-sm text-zinc-300">
          Upsert: {result.inserted} inserido(s), {result.updated} atualizado(s).
        </p>
      ) : null}
      {warnings.length > 0 ? <WarningsList warnings={warnings} /> : null}
    </section>
  );
}

function FolderInput({
  refValue,
  label,
  fileCount,
  onChange,
}: {
  refValue: MutableRefObject<HTMLInputElement | null>;
  label: string;
  fileCount: number;
  onChange: (files: File[]) => void;
}) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    onChange(Array.from(event.currentTarget.files ?? []));
  }

  return (
    <label className="flex flex-col gap-2 rounded-md border border-zinc-800 bg-zinc-950 p-3 text-sm text-zinc-300">
      {label}
      <input ref={refValue} type="file" multiple className="text-sm text-zinc-400" onChange={handleChange} />
      <span className="text-xs text-zinc-500">{fileCount} arquivo(s) selecionado(s)</span>
    </label>
  );
}

function WarningsList({ warnings }: { warnings: ImportWarning[] }) {
  const visibleWarnings = warnings.slice(0, 12);
  const hiddenCount = warnings.length - visibleWarnings.length;

  return (
    <div className="mt-4 rounded-md border border-amber-500/40 bg-amber-950/20 p-3">
      <p className="text-sm font-semibold text-amber-200">Avisos de importacao</p>
      <ul className="mt-2 space-y-1 text-sm text-amber-100">
        {visibleWarnings.map((warning, index) => (
          <li key={`${warning.fileName ?? "geral"}-${index}`}>
            {warning.fileName === null ? warning.message : `${warning.fileName}: ${warning.message}`}
          </li>
        ))}
      </ul>
      {hiddenCount > 0 ? <p className="mt-2 text-xs text-amber-200">+ {hiddenCount} aviso(s)</p> : null}
    </div>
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
        <CompareIcon />
      </div>
      <p className="mt-4 text-lg font-semibold text-zinc-100">Nenhum dataset encontrado</p>
      <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-400">
        Suba uma planta PNG para criar o dataset e gerar os tiles automaticamente.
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

function EmptyDatasetImportCard({ onImport }: { onImport: () => void }) {
  return (
    <section className="rounded-lg border-2 border-dashed border-emerald-500/60 bg-emerald-950/10 p-6">
      <p className="text-lg font-semibold text-emerald-200">Dataset vazio</p>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-300">
        Importe os PNGs e JSONs pareados para preencher esta pasta.
      </p>
      <button
        type="button"
        className="mt-5 h-10 rounded-md bg-emerald-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-emerald-300"
        onClick={onImport}
      >
        Importar tiles
      </button>
    </section>
  );
}

function AggregatePanel({
  aggregate,
  dataset,
  exporting,
  premarking,
  premarkProgress,
  onExport,
  onPremark,
}: {
  aggregate: AggregateSummary;
  dataset: DatasetOut;
  exporting: boolean;
  premarking: boolean;
  premarkProgress: string | null;
  onExport: () => void;
  onPremark: () => void;
}) {
  return (
    <section className="mb-6 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">{dataset.name}</h2>
          <p className="mt-1 text-sm text-zinc-400">{datasetContext(dataset)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-cyan-400/50 px-3 py-1 text-xs font-semibold text-cyan-300">
            {aggregate.tilesWithIa}/{aggregate.tiles} com IA
          </span>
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
            className="h-9 rounded-md bg-cyan-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={exporting}
            onClick={onExport}
          >
            {exporting ? "Exportando..." : "Exportar planta"}
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Metric label="Tiles" value={aggregate.tiles.toString()} tone="cyan" />
        <Metric label="Total gab" value={aggregate.gabTotal.toString()} />
        <Metric label="Total IA" value={aggregate.iaTotal.toString()} />
        <Metric label="Casados" value={aggregate.matched.toString()} tone="emerald" />
        <Metric label="Faltando" value={aggregate.missing.toString()} tone="red" />
        <Metric label="Sobrando" value={aggregate.extra.toString()} tone="amber" />
      </div>
      <div className="mt-3 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
        <p className="text-xs font-medium uppercase text-zinc-500">Acerto agregado</p>
        <p className="mt-1 text-2xl font-semibold text-emerald-300">{formatPct(aggregate.pctAcerto)}</p>
      </div>
      {premarkProgress !== null ? <p className="mt-3 text-sm font-semibold text-fuchsia-200">{premarkProgress}</p> : null}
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
  tone?: "zinc" | "cyan" | "emerald" | "red" | "amber";
}) {
  const toneClass: Record<typeof tone, string> = {
    zinc: "text-zinc-50",
    cyan: "text-cyan-300",
    emerald: "text-emerald-300",
    red: "text-red-300",
    amber: "text-amber-300",
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
      <p className="text-xs font-medium uppercase text-zinc-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${toneClass[tone]}`}>{value}</p>
    </div>
  );
}

function TileGroups({ groups, onOpen }: { groups: RowGroup[]; onOpen: (row: number, col: number) => void }) {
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
              <CompareCard
                key={`${tile.summary.row}_${tile.summary.col}`}
                tile={tile}
                onOpen={() => onOpen(tile.summary.row, tile.summary.col)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CompareCard({ tile, onOpen }: { tile: CompareTile; onOpen: () => void }) {
  const summary = tile.result?.summary;
  const matched =
    summary === undefined
      ? 0
      : summary.matchedExato + summary.matchedNomenclatura + summary.matchedDivergente;
  const hasIa = tile.detail?.ia_items !== null && tile.detail !== null;
  const canOpen = tile.detail !== null && tile.result !== null;
  const badge = tile.error !== null ? "erro" : !tile.summary.has_ia ? "sem extracao IA" : "com IA";
  const badgeClass =
    tile.error !== null
      ? "border-red-400/60 text-red-300"
      : hasIa
        ? "border-emerald-400/60 text-emerald-300"
        : "border-amber-400/60 text-amber-300";

  return (
    <article className={`rounded-lg border p-4 ${canOpen ? "border-zinc-800 bg-zinc-900" : "border-red-500/50 bg-red-950/10"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-zinc-100">
            Linha {tile.summary.row} - Coluna {tile.summary.col}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {tile.summary.image_width}x{tile.summary.image_height}px
          </p>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}>
          {badge}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <SmallStat label="Gab" value={summary?.gabTotal ?? tile.summary.gabarito_count} />
        <SmallStat label="IA" value={summary?.iaTotal ?? tile.summary.ia_count} />
        <SmallStat label="Casados" value={matched} tone="emerald" />
        <SmallStat label="Faltando" value={summary?.missing ?? "-"} tone="red" />
        <SmallStat label="Sobrando" value={summary?.extra ?? "-"} tone="magenta" />
        <SmallStat label="Acerto" value={summary === undefined ? "-" : formatPct(summary.pctAcerto)} tone="emerald" />
      </div>

      {tile.error !== null ? <p className="mt-4 text-sm leading-6 text-red-200">{tile.error}</p> : null}

      <button
        type="button"
        className={[
          "mt-4 h-9 w-full rounded-md px-3 text-sm font-semibold",
          canOpen ? "bg-cyan-400 text-zinc-950 hover:bg-cyan-300" : "cursor-not-allowed border border-zinc-700 text-zinc-500",
        ].join(" ")}
        disabled={!canOpen}
        onClick={onOpen}
      >
        Ver
      </button>
    </article>
  );
}

function SmallStat({
  label,
  value,
  tone = "zinc",
}: {
  label: string;
  value: number | string;
  tone?: "zinc" | "cyan" | "emerald" | "red" | "magenta";
}) {
  const toneClass: Record<typeof tone, string> = {
    zinc: "text-zinc-100",
    cyan: "text-cyan-300",
    emerald: "text-emerald-300",
    red: "text-red-300",
    magenta: "text-fuchsia-300",
  };

  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5">
      <p className="text-[11px] uppercase text-zinc-500">{label}</p>
      <p className={`text-sm font-semibold ${toneClass[tone]}`}>{value}</p>
    </div>
  );
}

async function loadDatasetAggregate(datasetName: string): Promise<AggregateSummary> {
  const payload = await getDataset(datasetName);
  const detailedTiles = await loadCompareTiles(datasetName, payload.tiles);
  return aggregateTiles(detailedTiles);
}

async function loadCompareTiles(datasetName: string, summaries: TileSummary[]): Promise<CompareTile[]> {
  return Promise.all(
    summaries.map(async (summary) => {
      try {
        const detail = await getTile(datasetName, summary.row, summary.col);
        return {
          summary,
          detail,
          result: compare(detail.gabarito_items, detail.ia_items ?? []),
          error: null,
        } satisfies CompareTile;
      } catch (err) {
        return {
          summary,
          detail: null,
          result: null,
          error: errorMessage(err, "Erro ao carregar tile."),
        } satisfies CompareTile;
      }
    }),
  );
}

async function uploadTilesInChunks(
  datasetName: string,
  tiles: UploadTileBody[],
  setProgress: (message: string) => void,
): Promise<UploadTilesResult> {
  const total: UploadTilesResult = { inserted: 0, updated: 0 };

  for (let start = 0; start < tiles.length; start += UPLOAD_CHUNK) {
    const chunk = tiles.slice(start, start + UPLOAD_CHUNK);
    const end = start + chunk.length;
    setProgress(`Enviando tiles ${start + 1}-${end} de ${tiles.length}...`);
    const result = await uploadTiles(datasetName, chunk);
    total.inserted += result.inserted;
    total.updated += result.updated;
  }

  return total;
}

async function prepareTilesForUpload(
  dataset: DatasetOut,
  gabFiles: File[],
  iaFiles: File[],
  setProgress: (message: string) => void,
): Promise<{ tiles: UploadTileBody[]; warnings: ImportWarning[] }> {
  const warnings: ImportWarning[] = [];
  const gabMap = collectGabaritoFiles(gabFiles, warnings);
  const iaMap = collectIaFiles(iaFiles, warnings);
  const tiles: UploadTileBody[] = [];
  const entries = Array.from(gabMap.values()).sort((a, b) => compareTilePosition(a.row, a.col, b.row, b.col));

  for (const entry of entries) {
    const key = tileKey(entry.row, entry.col);
    if (entry.png === undefined) {
      warnings.push({ fileName: entry.gabaritoJson?.name ?? null, message: `JSON sem PNG correspondente (chave: ${key})` });
      continue;
    }
    if (entry.gabaritoJson === undefined) {
      warnings.push({ fileName: entry.png.name, message: `PNG sem JSON correspondente (chave: ${key})` });
      continue;
    }

    setProgress(`Preparando tile ${key}...`);
    try {
      const gabPayload = await readJsonFile(entry.gabaritoJson);
      const [gabaritoItems, ignoredGab] = parseItems(gabPayload);
      pushIgnoredWarnings(warnings, entry.gabaritoJson.name, ignoredGab, "gabarito");

      const iaJson = iaMap.get(key);
      let iaItems: Item[] | undefined;
      if (iaJson === undefined) {
        warnings.push({ fileName: entry.png.name, message: `Tile ${key} sem JSON de IA.` });
      } else {
        const iaPayload = await readJsonFile(iaJson);
        const [parsedIaItems, ignoredIa] = parseItems(iaPayload);
        pushIgnoredWarnings(warnings, iaJson.name, ignoredIa, "ia");
        iaItems = withStatus(parsedIaItems, "ia");
      }

      const size = await readPngSize(entry.png, dataset, gabPayload, warnings);
      const imageB64 = await readFileAsBase64(entry.png);
      tiles.push({
        row: entry.row,
        col: entry.col,
        image_width: size.width,
        image_height: size.height,
        image_b64: imageB64,
        gabarito_items: withStatus(gabaritoItems, "confirmado"),
        ia_items: iaItems,
      });
    } catch (err) {
      warnings.push({ fileName: entry.png.name, message: errorMessage(err, `Falha ao preparar tile ${key}.`) });
    }
  }

  for (const [key, file] of iaMap) {
    if (!gabMap.has(key)) {
      warnings.push({ fileName: file.name, message: `IA sem PNG+JSON de gabarito correspondente (chave: ${key})` });
    }
  }

  return { tiles, warnings };
}

function collectGabaritoFiles(files: File[], warnings: ImportWarning[]): Map<string, ImportTileEntry> {
  const map = new Map<string, ImportTileEntry>();
  for (const file of files) {
    const pngMatch = GAB_PNG_RE.exec(file.name);
    const jsonMatch = GAB_JSON_RE.exec(file.name);
    if (pngMatch?.groups !== undefined) {
      const row = Number(pngMatch.groups.row);
      const col = Number(pngMatch.groups.col);
      const key = tileKey(row, col);
      const entry = map.get(key) ?? { row, col };
      entry.png = file;
      map.set(key, entry);
      continue;
    }
    if (jsonMatch?.groups !== undefined) {
      const row = Number(jsonMatch.groups.row);
      const col = Number(jsonMatch.groups.col);
      const key = tileKey(row, col);
      const entry = map.get(key) ?? { row, col };
      entry.gabaritoJson = file;
      map.set(key, entry);
      continue;
    }
    if (isJsonOrPng(file)) {
      warnings.push({ fileName: file.name, message: "nome fora do padrao <linha>_<coluna>_gabarito.png ou <linha>_<coluna>_overlay_gabarito.json" });
    }
  }
  return map;
}

function collectIaFiles(files: File[], warnings: ImportWarning[]): Map<string, File> {
  const map = new Map<string, File>();
  for (const file of files) {
    const match = IA_JSON_RE.exec(file.name);
    if (match?.groups !== undefined) {
      map.set(tileKey(Number(match.groups.row), Number(match.groups.col)), file);
      continue;
    }
    if (file.name.toLowerCase().endsWith(".json")) {
      warnings.push({ fileName: file.name, message: "nome fora do padrao <linha>_<coluna>_ia.json" });
    }
  }
  return map;
}

async function readJsonFile(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text()) as unknown;
  } catch (error) {
    throw new Error(`JSON invalido em ${file.name}`);
  }
}

async function readPngSize(
  file: File,
  dataset: DatasetOut,
  gabPayload: unknown,
  warnings: ImportWarning[],
): Promise<{ width: number; height: number }> {
  const src = URL.createObjectURL(file);
  try {
    return await readImageSize(src);
  } catch (error) {
    warnings.push({ fileName: file.name, message: "nao foi possivel ler dimensoes do PNG; usando JSON ou lado do dataset" });
    return {
      width: readNumber(gabPayload, "image_width", dataset.tile_w),
      height: readNumber(gabPayload, "image_height", dataset.tile_h),
    };
  } finally {
    URL.revokeObjectURL(src);
  }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Falha ao ler ${file.name}`));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = result.indexOf(",");
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

function readNumber(payload: unknown, key: string, fallback: number): number {
  if (typeof payload === "object" && payload !== null && !Array.isArray(payload)) {
    const value = (payload as Record<string, unknown>)[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return fallback;
}

function pushIgnoredWarnings(
  warnings: ImportWarning[],
  fileName: string,
  ignoredItems: IgnoredItem[],
  source: string,
) {
  for (const item of ignoredItems) {
    warnings.push({ fileName, message: `item ${source} ignorado no indice ${item.index}: ${item.reason}` });
  }
}

function withStatus(items: Item[], status: Item["status"]): Item[] {
  return items.map((item) => ({ ...item, status }));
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

function isJsonOrPng(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith(".json") || name.endsWith(".png");
}

function aggregateTiles(tiles: CompareTile[]): AggregateSummary {
  let gabTotal = 0;
  let iaTotal = 0;
  let exact = 0;
  let matched = 0;
  let missing = 0;
  let extra = 0;
  let tilesWithIa = 0;

  for (const tile of tiles) {
    if (tile.result === null) {
      continue;
    }
    const summary = tile.result.summary;
    gabTotal += summary.gabTotal;
    iaTotal += summary.iaTotal;
    exact += summary.matchedExato;
    matched += summary.matchedExato + summary.matchedNomenclatura + summary.matchedDivergente;
    missing += summary.missing;
    extra += summary.extra;
    if (tile.detail !== null && tile.detail.ia_items !== null) {
      tilesWithIa += 1;
    }
  }

  return {
    tiles: tiles.length,
    tilesWithIa,
    gabTotal,
    iaTotal,
    matched,
    missing,
    extra,
    pctAcerto: gabTotal === 0 ? 0 : exact / gabTotal,
  };
}

function groupByRow(tiles: CompareTile[]): RowGroup[] {
  const map = new Map<number, CompareTile[]>();
  for (const tile of tiles) {
    const bucket = map.get(tile.summary.row) ?? [];
    bucket.push(tile);
    map.set(tile.summary.row, bucket);
  }

  return Array.from(map.entries())
    .map(([row, rowTiles]) => ({ row, tiles: rowTiles.sort(compareTiles) }))
    .sort((a, b) => a.row - b.row);
}

function compareTiles(a: CompareTile, b: CompareTile): number {
  return compareTilePosition(a.summary.row, a.summary.col, b.summary.row, b.summary.col);
}

function compareTilePosition(rowA: number, colA: number, rowB: number, colB: number): number {
  if (rowA !== rowB) {
    return rowA - rowB;
  }
  return colA - colB;
}

function tileKey(row: number, col: number): string {
  return `${row}_${col}`;
}

function datasetContext(dataset: DatasetOut): string {
  return `Planta ${dataset.planta ?? "-"} - ${dataset.andar ?? "-"} | tiles ${dataset.tile_w}x${dataset.tile_h} px | overlap ${dataset.overlap} px`;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function formatPct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function CompareIcon() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h13" />
      <path d="M14 4l3 3-3 3" />
      <path d="M20 17H7" />
      <path d="M10 14l-3 3 3 3" />
    </svg>
  );
}
