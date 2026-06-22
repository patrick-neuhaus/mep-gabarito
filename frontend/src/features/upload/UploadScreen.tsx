import { useEffect, useRef, useState, type DragEvent } from "react";
import { parseItems, type IgnoredItem, type Item } from "../../lib/parse";
import type { EditorImage } from "../editor/state";

interface UploadScreenProps {
  onOpenEditor: (payload: { image: EditorImage; items: Item[]; source_items: Item[] }) => void;
}

type UploadStatus = "empty" | "loading" | "error" | "success";

interface PngState {
  fileName: string;
  width: number;
  height: number;
  src: string;
}

interface JsonState {
  fileName: string;
  items: Item[];
  ignored: IgnoredItem[];
}

export function UploadScreen({ onOpenEditor }: UploadScreenProps) {
  const [png, setPng] = useState<PngState | null>(null);
  const [json, setJson] = useState<JsonState | null>(null);
  const [status, setStatus] = useState<UploadStatus>("empty");
  const [error, setError] = useState<string | null>(null);
  const activeObjectUrl = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (activeObjectUrl.current !== null) {
        URL.revokeObjectURL(activeObjectUrl.current);
      }
    };
  }, []);

  const canOpen = status === "success" && png !== null && json !== null && json.items.length > 0;

  async function handlePngFile(file: File | undefined) {
    if (file === undefined) {
      return;
    }

    if (!isPng(file)) {
      setPng(null);
      setError("Envie um arquivo PNG.");
      setStatus("error");
      return;
    }

    setStatus("loading");
    setError(null);

    const src = URL.createObjectURL(file);
    try {
      const { width, height } = await readImageSize(src);
      if (width <= 0 || height <= 0) {
        throw new Error("invalid_size");
      }

      if (activeObjectUrl.current !== null) {
        URL.revokeObjectURL(activeObjectUrl.current);
      }
      activeObjectUrl.current = src;

      setPng({
        fileName: file.name,
        width,
        height,
        src,
      });
      setStatus(json !== null && json.items.length > 0 ? "success" : "empty");
    } catch {
      URL.revokeObjectURL(src);
      setPng(null);
      setError("PNG nao abriu ou tem dimensoes invalidas.");
      setStatus("error");
    }
  }

  async function handleJsonFile(file: File | undefined) {
    if (file === undefined) {
      return;
    }

    setStatus("loading");
    setError(null);

    try {
      const data: unknown = JSON.parse(await file.text());
      const [items, ignored] = parseItems(data);
      setJson({
        fileName: file.name,
        items,
        ignored,
      });

      if (items.length === 0) {
        setError("JSON valido, mas sem itens validos para abrir no editor.");
        setStatus("error");
        return;
      }

      setStatus(png !== null ? "success" : "empty");
    } catch {
      setJson(null);
      setError("JSON invalido. Revise o arquivo exportado pela IA.");
      setStatus("error");
    }
  }

  function openEditor() {
    if (!canOpen) {
      return;
    }

    const image: EditorImage = {
      name: png.fileName,
      width: png.width,
      height: png.height,
      src: png.src,
    };
    activeObjectUrl.current = null;
    onOpenEditor({
      image,
      items: json.items,
      source_items: json.items,
    });
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-50">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center px-6 py-10">
        <header className="mb-8">
          <p className="text-sm font-medium uppercase tracking-wide text-cyan-300">mep-gabarito</p>
          <h1 className="mt-2 text-3xl font-semibold">Upload do gabarito IA</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-300">
            Envie uma planta PNG e o JSON da IA. O editor usa as dimensoes reais da imagem e mostra
            itens ignorados antes de abrir.
          </p>
        </header>

        <section className="grid gap-4 md:grid-cols-2">
          <Dropzone
            accept="image/png"
            description="PNG da planta"
            fileName={png?.fileName ?? null}
            meta={png === null ? null : `${png.width} x ${png.height}px`}
            onDropFile={handlePngFile}
          />
          <Dropzone
            accept="application/json,.json"
            description="JSON da IA"
            fileName={json?.fileName ?? null}
            meta={json === null ? null : `${json.items.length} caixas, ${json.ignored.length} ignoradas`}
            onDropFile={handleJsonFile}
          />
        </section>

        <section className="mt-6 rounded-lg border border-zinc-800 bg-zinc-900 p-5">
          <StatusMessage status={status} error={error} png={png} json={json} />

          {json !== null && json.ignored.length > 0 ? (
            <div className="mt-5">
              <h2 className="text-sm font-semibold text-zinc-100">Ignorados</h2>
              <ul className="mt-3 max-h-44 space-y-2 overflow-auto pr-2 text-sm text-zinc-300">
                {json.ignored.slice(0, 20).map((ignored) => (
                  <li key={`${ignored.index}-${ignored.reason}`} className="rounded border border-zinc-800 p-3">
                    <span className="font-medium text-zinc-100">#{ignored.index}</span>{" "}
                    <span className="text-zinc-400">{ignored.reason}</span>
                  </li>
                ))}
              </ul>
              {json.ignored.length > 20 ? (
                <p className="mt-2 text-xs text-zinc-500">
                  Mostrando 20 de {json.ignored.length} itens ignorados.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="mt-6 flex items-center justify-between gap-4">
            <p className="text-sm text-zinc-400">
              {canOpen ? "Pronto para abrir o placeholder do editor." : "PNG e JSON com ao menos 1 caixa sao obrigatorios."}
            </p>
            <button
              type="button"
              className="rounded-md bg-cyan-400 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400"
              disabled={!canOpen}
              onClick={openEditor}
            >
              Abrir editor
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}

interface DropzoneProps {
  accept: string;
  description: string;
  fileName: string | null;
  meta: string | null;
  onDropFile: (file: File | undefined) => void;
}

function Dropzone({ accept, description, fileName, meta, onDropFile }: DropzoneProps) {
  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    onDropFile(event.dataTransfer.files[0]);
  }

  return (
    <label
      className="flex min-h-44 cursor-pointer flex-col justify-center rounded-lg border border-dashed border-zinc-700 bg-zinc-900 p-5 transition hover:border-cyan-400 hover:bg-zinc-900/80"
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      <input
        className="sr-only"
        type="file"
        accept={accept}
        onChange={(event) => onDropFile(event.currentTarget.files?.[0])}
      />
      <span className="text-sm font-semibold text-zinc-100">{description}</span>
      <span className="mt-2 text-sm text-zinc-400">Clique ou arraste o arquivo aqui.</span>
      {fileName !== null ? (
        <span className="mt-5 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-200">
          {fileName}
          {meta !== null ? <span className="block text-xs text-zinc-500">{meta}</span> : null}
        </span>
      ) : null}
    </label>
  );
}

interface StatusMessageProps {
  status: UploadStatus;
  error: string | null;
  png: PngState | null;
  json: JsonState | null;
}

function StatusMessage({ status, error, png, json }: StatusMessageProps) {
  if (status === "loading") {
    return <p className="text-sm text-cyan-200">Lendo arquivo...</p>;
  }

  if (status === "error") {
    return <p className="text-sm text-red-300">{error ?? "Erro ao processar arquivos."}</p>;
  }

  if (status === "success" && json !== null) {
    return (
      <p className="text-sm text-emerald-300">
        {json.items.length} caixas, {json.ignored.length} ignoradas.
      </p>
    );
  }

  if (png !== null || json !== null) {
    return <p className="text-sm text-zinc-300">Arquivo recebido. Envie o par restante para continuar.</p>;
  }

  return <p className="text-sm text-zinc-300">Aguardando PNG e JSON da IA.</p>;
}

function isPng(file: File): boolean {
  return file.type === "image/png" || file.name.toLowerCase().endsWith(".png");
}

async function readImageSize(src: string): Promise<{ width: number; height: number }> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
}
