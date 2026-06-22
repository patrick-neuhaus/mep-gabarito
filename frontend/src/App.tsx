import { useReducer } from "react";
import { EditorPlaceholder } from "./features/editor/EditorPlaceholder";
import { editorReducer, initialEditorState, type EditorImage } from "./features/editor/state";
import { UploadScreen } from "./features/upload/UploadScreen";
import type { Item } from "./lib/parse";

export default function App() {
  const [state, dispatch] = useReducer(editorReducer, initialEditorState);

  function handleOpenEditor(payload: { image: EditorImage; items: Item[]; source_items: Item[] }) {
    dispatch({
      type: "LOAD",
      image: payload.image,
      items: payload.items,
      source_items: payload.source_items,
    });
  }

  function handleBackToUpload() {
    if (state.image !== null) {
      URL.revokeObjectURL(state.image.src);
    }
    dispatch({ type: "RESET" });
  }

  if (state.image === null) {
    return <UploadScreen onOpenEditor={handleOpenEditor} />;
  }

  return <EditorPlaceholder state={state} onBack={handleBackToUpload} />;
}
