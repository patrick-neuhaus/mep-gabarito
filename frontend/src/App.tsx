import { useReducer, useState } from "react";
import { CompareScreen } from "./features/compare/CompareScreen";
import { Editor } from "./features/editor/Editor";
import { editorReducer, initialEditorState } from "./features/editor/state";
import { GalleryScreen } from "./features/gallery/GalleryScreen";
import { getPair, listPairs, putPair } from "./lib/pairStore";
import type { Item } from "./lib/parse";
import { matchRoute, toDatasets, toGallery } from "./lib/routes";
import { useUrlRoute } from "./lib/useUrlRoute";

export default function App() {
  const [state, dispatch] = useReducer(editorReducer, initialEditorState);
  const [openPairId, setOpenPairId] = useState<string | null>(null);
  const { path, navigate } = useUrlRoute();
  const route = matchRoute(path);

  async function handleOpenPair(id: string) {
    const record = await getPair(id);
    if (record === undefined) {
      return;
    }
    // Revoke any previous objectURL stored in state before creating a new one.
    if (state.image !== null) {
      URL.revokeObjectURL(state.image.src);
    }
    const src = URL.createObjectURL(record.imageBlob);
    dispatch({
      type: "LOAD",
      image: { name: record.imageName, width: record.width, height: record.height, src },
      items: record.items,
      source_items: record.source_items,
    });
    setOpenPairId(id);
  }

  function handleBack() {
    // Revoke before RESET so state.image is still accessible.
    if (state.image !== null) {
      URL.revokeObjectURL(state.image.src);
    }
    dispatch({ type: "RESET" });
    setOpenPairId(null);
    navigate(toGallery());
  }

  async function handleSave(items: Item[]) {
    if (openPairId === null) {
      return;
    }
    const record = await getPair(openPairId);
    if (record === undefined) {
      return;
    }
    const nextStatus =
      record.status === "validado" || record.status === "rejeitado" ? record.status : "salvo";
    await putPair({ ...record, items, status: nextStatus, updatedAt: Date.now() });
  }

  function handleSaveSafe(items: Item[]) {
    handleSave(items).catch((e) => console.error("[editor] handleSave IDB error", e));
  }

  // Salva edições, marca validado e pula pro próximo tile pendente (loop de revisão).
  async function handleCorrigido(items: Item[]) {
    if (openPairId === null) {
      return;
    }
    const current = await getPair(openPairId);
    if (current === undefined) {
      return;
    }
    await putPair({ ...current, items, status: "validado", updatedAt: Date.now() });

    const all = await listPairs(); // já vem ordenado por key (mesma ordem da galeria)
    const idx = all.findIndex((p) => p.id === openPairId);
    const ordered = [...all.slice(idx + 1), ...all.slice(0, idx + 1)];
    const next = ordered.find((p) => p.status !== "validado" && p.status !== "rejeitado");
    if (next === undefined) {
      handleBack(); // todos revisados → volta pra galeria
      return;
    }
    await handleOpenPair(next.id);
  }

  function handleCorrigidoSafe(items: Item[]) {
    handleCorrigido(items).catch((e) => console.error("[editor] handleCorrigido IDB error", e));
  }

  function handleOpenPairSafe(id: string) {
    handleOpenPair(id).catch((e) => console.error("[gallery] handleOpenPair IDB error", e));
  }

  if (openPairId === null) {
    if (route.name !== "gallery") {
      return <CompareScreen route={route} navigate={navigate} />;
    }

    return (
      <>
        <GalleryCompareNav onOpenCompare={() => navigate(toDatasets())} />
        <GalleryScreen onOpenPair={handleOpenPairSafe} />
      </>
    );
  }

  return (
    <Editor
      state={state}
      dispatch={dispatch}
      onBack={handleBack}
      onSave={handleSaveSafe}
      onCorrigido={handleCorrigidoSafe}
    />
  );
}

function GalleryCompareNav({ onOpenCompare }: { onOpenCompare: () => void }) {
  return (
    <div className="bg-zinc-950 text-zinc-50">
      <div className="mx-auto flex w-full max-w-screen-2xl justify-end px-4 pt-6 sm:px-6 lg:px-8">
        <button
          type="button"
          className="inline-flex h-9 items-center rounded-md border border-cyan-400/60 px-4 text-sm font-semibold text-cyan-300 hover:bg-cyan-950/40"
          onClick={onOpenCompare}
        >
          Comparar IA
        </button>
      </div>
    </div>
  );
}
