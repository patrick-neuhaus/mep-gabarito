import { useCallback, useEffect, useRef, useState } from "react";
import { isPng, readImageSize } from "../../lib/image";
import { parseItems } from "../../lib/parse";
import { pairFiles } from "../../lib/pairing";
import { deletePair, getPair, listPairs, putPair, type PairRecord, type PairStatus } from "../../lib/pairStore";
import { buildExportFromPair, downloadZip } from "../../api/gabaritos";
import { itemsEqual } from "../editor/state";

interface GalleryScreenProps {
  onOpenPair: (id: string) => void;
}

export function GalleryScreen({ onOpenPair }: GalleryScreenProps) {
  const [records, setRecords] = useState<PairRecord[]>([]);
  const [importing, setImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setRecords(await listPairs());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleFiles(files: FileList | null) {
    if (files === null || files.length === 0) {
      return;
    }

    setImporting(true);
    setImportErrors([]);

    const fileArray = Array.from(files);
    const { pairs, unpaired } = pairFiles(fileArray);

    const errors: string[] = unpaired.map((u) => u.reason);

    try {
      for (const pair of pairs) {
        try {
          if (!isPng(pair.png)) {
            errors.push(`${pair.png.name}: não é um PNG válido`);
            continue;
          }

          const jsonText = await pair.json.text();
          const data: unknown = JSON.parse(jsonText);
          const [source_items] = parseItems(data);

          const src = URL.createObjectURL(pair.png);
          let width: number;
          let height: number;
          // Revoke only after readImageSize settles; revoking inside finally
          // would race with image.decode() and produce blank dimensions.
          const size = await readImageSize(src).finally(() => URL.revokeObjectURL(src));
          width = size.width;
          height = size.height;
          if (width <= 0 || height <= 0) {
            throw new Error("dimensões inválidas");
          }

          const record: PairRecord = {
            id: crypto.randomUUID(),
            key: pair.key,
            imageName: pair.png.name,
            width,
            height,
            imageBlob: pair.png,
            source_items,
            items: source_items.map((item) => ({ ...item, bbox_2d: [...item.bbox_2d] as typeof item.bbox_2d })),
            status: "pendente",
            updatedAt: Date.now(),
          };

          await putPair(record);
        } catch (err) {
          errors.push(`${pair.key}: ${err instanceof Error ? err.message : "erro ao importar"}`);
        }
      }

      setImportErrors(errors);
      await refresh();
    } catch (err) {
      setImportErrors((prev) => [...prev, err instanceof Error ? err.message : "erro inesperado ao atualizar galeria"]);
    } finally {
      setImporting(false);
    }
  }

  // Exporta só os tiles que mudaram de verdade (items != source_items), no schema da IA.
  function handleExportCorrigidos() {
    setExportMsg(null);
    listPairs()
      .then((all) => {
        const changed = all.filter((r) => !itemsEqual(r.items, r.source_items));
        if (changed.length === 0) {
          setExportMsg("Nenhum tile com correção — todos iguais ao original. Nada a exportar.");
          return;
        }
        const now = new Date().toISOString();
        const files = changed.map((rec) => {
          const exp = buildExportFromPair(rec, now);
          exp.image = `${rec.key}_overlay.png`; // casa com o nome original do Jonas
          return { name: `${rec.key}_overlay_gabarito.json`, text: JSON.stringify(exp, null, 2) };
        });
        downloadZip("gabaritos_corrigidos.zip", files);
        const skipped = all.length - changed.length;
        setExportMsg(
          `gabaritos_corrigidos.zip baixado — ${changed.length} JSON(s): ${changed.map((r) => r.key).join(", ")}.` +
            (skipped > 0 ? ` ${skipped} sem mudança ignorado(s).` : ""),
        );
      })
      .catch((e) => {
        console.error("[gallery] export corrigidos error", e);
        setExportMsg("Erro ao exportar — veja o console.");
      });
  }

  const isEmpty = records.length === 0;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-50">
      <div className="mx-auto w-full max-w-6xl px-6 py-10">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-cyan-300">mep-gabarito</p>
            <h1 className="mt-2 text-3xl font-semibold">Galeria</h1>
            {!isEmpty && (
              <p className="mt-1 text-sm text-zinc-400">
                <span className="font-semibold text-emerald-300">
                  {records.filter((r) => r.status === "validado").length}
                </span>{" "}
                de {records.length} corrigidos
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isEmpty && (
              <button
                type="button"
                onClick={handleExportCorrigidos}
                className="inline-flex h-9 items-center rounded-md border border-emerald-400/60 px-4 text-sm font-semibold text-emerald-300 hover:bg-emerald-950/40"
                title="Baixa só os tiles com correção (diff vs original), no schema da IA"
              >
                Exportar corrigidos
              </button>
            )}
            <ImportButton onFiles={handleFiles} importing={importing} />
          </div>
        </header>

        {importErrors.length > 0 && (
          <div className="mb-6 rounded-lg border border-red-800 bg-red-950/40 p-4">
            <p className="mb-2 text-sm font-semibold text-red-300">Arquivos sem par ou com erro:</p>
            <ul className="space-y-1">
              {importErrors.map((msg, i) => (
                <li key={i} className="text-sm text-red-200">
                  {msg}
                </li>
              ))}
            </ul>
          </div>
        )}

        {exportMsg && (
          <div className="mb-6 rounded-lg border border-emerald-800 bg-emerald-950/30 p-4">
            <p className="text-sm text-emerald-200">{exportMsg}</p>
          </div>
        )}

        {isEmpty ? (
          <EmptyState onFiles={handleFiles} importing={importing} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {records.map((record) => (
              <PairCard
                key={record.id}
                record={record}
                onOpen={() => onOpenPair(record.id)}
                onValidate={() => {
                  // Read-then-write is safe here: GalleryScreen and Editor are
                  // mutually exclusive renders (App.tsx toggles on openPairId),
                  // so no concurrent editor save can race these gallery writes.
                  getPair(record.id).then(async (fresh) => {
                    if (fresh === undefined) return;
                    await putPair({ ...fresh, status: "validado", updatedAt: Date.now() });
                    await refresh();
                  }).catch((e) => console.error("[gallery] onValidate IDB error", e));
                }}
                onReject={() => {
                  getPair(record.id).then(async (fresh) => {
                    if (fresh === undefined) return;
                    await putPair({ ...fresh, status: "rejeitado", updatedAt: Date.now() });
                    await refresh();
                  }).catch((e) => console.error("[gallery] onReject IDB error", e));
                }}
                onRemove={() => {
                  deletePair(record.id).then(() => refresh()).catch((e) =>
                    console.error("[gallery] onRemove IDB error", e)
                  );
                }}
              />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

// ── Import button (always available once gallery has records) ─────────────────

interface ImportButtonProps {
  onFiles: (files: FileList | null) => void;
  importing: boolean;
}

function ImportButton({ onFiles, importing }: ImportButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <label className="cursor-pointer">
      <input
        ref={inputRef}
        type="file"
        multiple
        // webkitdirectory allows folder pick; we also support individual file selection.
        // The attribute is non-standard but widely supported (Chrome, Edge, Firefox 50+).
        {...{ webkitdirectory: "", directory: "" }}
        className="sr-only"
        onChange={(e) => {
          onFiles(e.currentTarget.files);
          // Reset so the same folder can be re-imported after changes.
          e.currentTarget.value = "";
        }}
      />
      <span
        className={[
          "inline-flex h-9 items-center rounded-md border px-4 text-sm font-semibold transition",
          importing
            ? "cursor-not-allowed border-zinc-700 text-zinc-500"
            : "border-cyan-400 bg-cyan-400 text-zinc-950 hover:bg-cyan-300",
        ].join(" ")}
      >
        {importing ? "Importando..." : "Importar pasta"}
      </span>
    </label>
  );
}

// ── Empty state with full-width dropzone ──────────────────────────────────────

interface EmptyStateProps {
  onFiles: (files: FileList | null) => void;
  importing: boolean;
}

function EmptyState({ onFiles, importing }: EmptyStateProps) {
  const [dragOver, setDragOver] = useState(false);

  return (
    <label
      className={[
        "flex min-h-72 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed transition",
        dragOver ? "border-cyan-400 bg-cyan-400/5" : "border-zinc-700 bg-zinc-900/50 hover:border-cyan-400/60",
      ].join(" ")}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        onFiles(e.dataTransfer.files);
      }}
    >
      <input
        type="file"
        multiple
        {...{ webkitdirectory: "", directory: "" }}
        className="sr-only"
        onChange={(e) => {
          onFiles(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />

      <div className="flex flex-col items-center gap-3 px-6 text-center">
        <div className="rounded-full border border-zinc-700 bg-zinc-900 p-4">
          <FolderIcon />
        </div>
        <p className="text-lg font-semibold text-zinc-100">
          {importing ? "Importando..." : "Nenhum par importado"}
        </p>
        <p className="max-w-sm text-sm leading-6 text-zinc-400">
          Clique para selecionar uma pasta com os PNGs e JSONs, ou arraste os arquivos aqui.
          Os pares são detectados automaticamente pelo prefixo do nome.
        </p>
      </div>
    </label>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────

interface PairCardProps {
  record: PairRecord;
  onOpen: () => void;
  onValidate: () => void;
  onReject: () => void;
  onRemove: () => void;
}

function PairCard({ record, onOpen, onValidate, onReject, onRemove }: PairCardProps) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    // record.id é estável; imageBlob é recriado a cada listPairs
    const url = URL.createObjectURL(record.imageBlob);
    setThumbUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record.id]);

  return (
    <div className={`flex flex-col overflow-hidden rounded-xl border ${cardFrameClass(record.status)}`}>
      {/* Thumbnail */}
      <div className="relative h-36 overflow-hidden bg-zinc-950">
        {thumbUrl !== null ? (
          <img
            src={thumbUrl}
            alt={record.imageName}
            className="h-full w-full object-contain"
            style={{ filter: "grayscale(1)" }}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-zinc-700">
            <FolderIcon />
          </div>
        )}
        <div className="absolute right-2 top-2">
          <StatusBadge status={record.status} />
        </div>
      </div>

      {/* Info */}
      <div className="flex flex-1 flex-col gap-3 p-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-zinc-100" title={record.imageName}>
            {record.key}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {record.items.length} caixas · {record.width}×{record.height}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className="flex-1 rounded-md bg-cyan-400 px-2 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
            onClick={onOpen}
          >
            Abrir
          </button>
          <button
            type="button"
            className="rounded-md border border-emerald-400/50 px-2 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-950/50"
            onClick={onValidate}
            title="Marcar como validado"
          >
            Validar
          </button>
          <button
            type="button"
            className="rounded-md border border-red-400/40 px-2 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-950/40"
            onClick={onReject}
            title="Marcar como rejeitado"
          >
            Rejeitar
          </button>
          <button
            type="button"
            className="rounded-md border border-zinc-700 px-2 py-1.5 text-xs text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
            onClick={onRemove}
            title="Remover da galeria"
          >
            Remover
          </button>
        </div>
      </div>
    </div>
  );
}

function cardFrameClass(status: PairStatus): string {
  if (status === "validado") return "border-emerald-500/70 bg-emerald-950/20";
  if (status === "rejeitado") return "border-red-500/60 bg-red-950/20";
  return "border-zinc-800 bg-zinc-900";
}

function StatusBadge({ status }: { status: PairStatus }) {
  const styles: Record<PairStatus, string> = {
    pendente: "border-zinc-600 text-zinc-300 bg-zinc-950/80",
    salvo: "border-cyan-400/60 text-cyan-300 bg-zinc-950/80",
    validado: "border-emerald-400/60 text-emerald-300 bg-zinc-950/80",
    rejeitado: "border-red-400/60 text-red-300 bg-zinc-950/80",
  };
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${styles[status]}`}>
      {status}
    </span>
  );
}

function FolderIcon() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  );
}
