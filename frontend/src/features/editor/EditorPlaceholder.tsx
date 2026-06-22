import type { EditorState } from "./state";

interface EditorPlaceholderProps {
  state: EditorState;
  onBack: () => void;
}

export function EditorPlaceholder({ state, onBack }: EditorPlaceholderProps) {
  if (state.image === null) {
    return null;
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-50">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center px-6 py-10">
        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-cyan-300">editor placeholder</p>
            <h1 className="mt-2 text-3xl font-semibold">{state.image.name}</h1>
            <p className="mt-3 text-sm text-zinc-300">
              Canvas Konva entra na S4. Esta slice confirma carga de imagem, itens e estado.
            </p>
          </div>
          <button
            type="button"
            className="w-fit rounded-md border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-100 hover:border-cyan-400"
            onClick={onBack}
          >
            Voltar
          </button>
        </header>

        <section className="grid gap-4 sm:grid-cols-3">
          <InfoTile label="Imagem" value={`${state.image.width} x ${state.image.height}px`} />
          <InfoTile label="Itens" value={String(state.items.length)} />
          <InfoTile label="Originais" value={String(state.source_items.length)} />
        </section>

        <section className="mt-6 rounded-lg border border-zinc-800 bg-zinc-900 p-5">
          <h2 className="text-sm font-semibold text-zinc-100">Estado inicial</h2>
          <dl className="mt-4 grid gap-3 text-sm text-zinc-300 sm:grid-cols-2">
            <div>
              <dt className="text-zinc-500">Fundo</dt>
              <dd>{state.bg}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Esquema de cor</dt>
              <dd>{state.colorScheme}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Zoom</dt>
              <dd>{state.view.zoom}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Historico</dt>
              <dd>
                {state.history.past.length} past / {state.history.future.length} future
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
  );
}

interface InfoTileProps {
  label: string;
  value: string;
}

function InfoTile({ label, value }: InfoTileProps) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <dt className="text-sm text-zinc-500">{label}</dt>
      <dd className="mt-2 text-2xl font-semibold text-zinc-50">{value}</dd>
    </div>
  );
}
