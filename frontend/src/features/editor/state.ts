import type { Item, ItemStatus } from "../../lib/parse";
import type { BBoxNorm } from "../../lib/coords";

export interface EditorImage {
  name: string;
  width: number;
  height: number;
  src: string;
}

export interface EditorView {
  zoom: number;
  panX: number;
  panY: number;
}

export type EditorBg = "color" | "faded" | "gray";
export type EditorColorScheme = "duct" | "category" | "mono";

export interface EditorHistory {
  past: Item[][];
  future: Item[][];
}

export interface EditorState {
  image: EditorImage | null;
  items: Item[];
  source_items: Item[];
  selectedId: string | null;
  view: EditorView;
  bg: EditorBg;
  colorScheme: EditorColorScheme;
  addMode: boolean;
  history: EditorHistory;
}

export type EditorAction =
  | { type: "LOAD"; image: EditorImage; items: Item[]; source_items: Item[] }
  | { type: "RESET" }
  | { type: "SELECT"; id: string | null }
  | { type: "MOVE"; id: string; bbox_2d: BBoxNorm }
  | { type: "RESIZE"; id: string; bbox_2d: BBoxNorm }
  | { type: "ADD"; item: Item }
  | { type: "DELETE"; id: string }
  | { type: "EDIT_FIELD"; id: string; field: keyof Item; value: Item[keyof Item] }
  | { type: "TOGGLE_AMBIGUOUS"; id: string }
  | { type: "SET_STATUS"; id: string; status: ItemStatus }
  | { type: "UNDO" }
  | { type: "REDO" }
  | { type: "SET_VIEW"; view: EditorView }
  | { type: "SET_BG"; bg: EditorBg }
  | { type: "SET_SCHEME"; colorScheme: EditorColorScheme }
  | { type: "TOGGLE_ADD" };

const defaultView: EditorView = {
  zoom: 1,
  panX: 0,
  panY: 0,
};

export const initialEditorState: EditorState = {
  image: null,
  items: [],
  source_items: [],
  selectedId: null,
  view: defaultView,
  bg: "color",
  colorScheme: "duct",
  addMode: false,
  history: {
    past: [],
    future: [],
  },
};

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "LOAD": {
      const items = cloneItems(action.items);
      return {
        ...initialEditorState,
        image: action.image,
        items,
        source_items: cloneItems(action.source_items),
      };
    }

    case "RESET":
      return initialEditorState;

    case "SELECT":
      return {
        ...state,
        selectedId: action.id,
      };

    case "SET_VIEW":
      return {
        ...state,
        view: action.view,
      };

    case "SET_BG":
      return {
        ...state,
        bg: action.bg,
      };

    case "SET_SCHEME":
      return {
        ...state,
        colorScheme: action.colorScheme,
      };

    case "TOGGLE_ADD":
      return {
        ...state,
        addMode: !state.addMode,
      };

    case "MOVE":
    case "RESIZE":
    case "ADD":
    case "DELETE":
    case "EDIT_FIELD":
    case "TOGGLE_AMBIGUOUS":
    case "SET_STATUS":
    case "UNDO":
    case "REDO":
      // S4/S5 implement item mutations and history behavior.
      return state;

    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

function cloneItems(items: Item[]): Item[] {
  return items.map((item) => ({
    ...item,
    bbox_2d: [...item.bbox_2d],
  }));
}
