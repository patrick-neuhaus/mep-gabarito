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
  bg: "gray",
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
      return updateItem(state, action.id, (item) => ({
        ...item,
        bbox_2d: [...action.bbox_2d],
        status: item.status === "ia" ? "corrigido" : item.status,
      }));

    case "ADD":
      return withItemsHistory(state, [...state.items, cloneItem(action.item)], action.item.id);

    case "DELETE": {
      const nextItems = state.items.filter((item) => item.id !== action.id);
      return withItemsHistory(state, nextItems, state.selectedId === action.id ? null : state.selectedId);
    }

    case "EDIT_FIELD":
      return updateItem(state, action.id, (item) => {
        const next = {
          ...item,
          [action.field]: action.field === "bbox_2d" ? [...(action.value as BBoxNorm)] : action.value,
        };
        if (action.field !== "status" && item.status === "ia") {
          next.status = "corrigido";
        }
        return next;
      });

    case "TOGGLE_AMBIGUOUS":
      return updateItem(state, action.id, (item) => ({
        ...item,
        ambiguous: !item.ambiguous,
        status: item.status === "ia" ? "corrigido" : item.status,
      }));

    case "SET_STATUS":
      return updateItem(state, action.id, (item) => ({
        ...item,
        status: action.status,
      }));

    case "UNDO":
      if (state.history.past.length === 0) {
        return state;
      }
      return restoreHistory(state, "undo");

    case "REDO":
      if (state.history.future.length === 0) {
        return state;
      }
      return restoreHistory(state, "redo");

    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

function cloneItems(items: Item[]): Item[] {
  return items.map(cloneItem);
}

function cloneItem(item: Item): Item {
  return {
    ...item,
    bbox_2d: [...item.bbox_2d],
  };
}

function updateItem(state: EditorState, id: string, updater: (item: Item) => Item): EditorState {
  let changed = false;
  const nextItems = state.items.map((item) => {
    if (item.id !== id) {
      return item;
    }
    changed = true;
    return cloneItem(updater(item));
  });

  if (!changed) {
    return state;
  }
  return withItemsHistory(state, nextItems, state.selectedId);
}

function withItemsHistory(state: EditorState, nextItems: Item[], selectedId: string | null): EditorState {
  const clonedNext = cloneItems(nextItems);
  if (itemsEqual(state.items, clonedNext)) {
    return state;
  }

  return {
    ...state,
    items: clonedNext,
    selectedId: selectedIdExists(clonedNext, selectedId) ? selectedId : null,
    history: {
      past: [...state.history.past, cloneItems(state.items)],
      future: [],
    },
  };
}

function restoreHistory(state: EditorState, direction: "undo" | "redo"): EditorState {
  if (direction === "undo") {
    const previous = state.history.past[state.history.past.length - 1];
    const past = state.history.past.slice(0, -1);
    const items = cloneItems(previous);
    return {
      ...state,
      items,
      selectedId: selectedIdExists(items, state.selectedId) ? state.selectedId : null,
      history: {
        past,
        future: [cloneItems(state.items), ...state.history.future],
      },
    };
  }

  const next = state.history.future[0];
  const future = state.history.future.slice(1);
  const items = cloneItems(next);
  return {
    ...state,
    items,
    selectedId: selectedIdExists(items, state.selectedId) ? state.selectedId : null,
    history: {
      past: [...state.history.past, cloneItems(state.items)],
      future,
    },
  };
}

function selectedIdExists(items: Item[], selectedId: string | null): boolean {
  return selectedId !== null && items.some((item) => item.id === selectedId);
}

export function itemsEqual(left: Item[], right: Item[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((item, index) => {
    const other = right[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.text === other.text &&
      item.type === other.type &&
      item.cor === other.cor &&
      item.categoria === other.categoria &&
      item.ambiguous === other.ambiguous &&
      item.status === other.status &&
      bboxEqual(item.bbox_2d, other.bbox_2d)
    );
  });
}

function bboxEqual(left: BBoxNorm, right: BBoxNorm): boolean {
  return left.every((value, index) => value === right[index]);
}
