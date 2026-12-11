export const REFERENCE_PAGE_SIZE = 80;

export type ReferenceResourceState<T> =
  | { key: string; attempt: number; status: "loading" }
  | { key: string; attempt: number; status: "ready"; value: T }
  | {
      key: string;
      attempt: number;
      status: "error";
      missing: boolean;
      stale: boolean;
    };

export type ReferenceResourceEvent<T> =
  | { type: "SYNC_KEY"; key: string }
  | { type: "RETRY"; key: string }
  | { type: "SUCCEED"; key: string; attempt: number; value: T }
  | {
      type: "FAIL";
      key: string;
      attempt: number;
      missing: boolean;
      stale: boolean;
    };

export function initialReferenceResourceState<T>(
  key: string | null,
): ReferenceResourceState<T> {
  return { key: key || "", attempt: 0, status: "loading" };
}

export function referenceResourceReducer<T>(
  state: ReferenceResourceState<T>,
  event: ReferenceResourceEvent<T>,
): ReferenceResourceState<T> {
  switch (event.type) {
    case "SYNC_KEY":
      if (state.key === event.key) return state;
      return { key: event.key, attempt: 0, status: "loading" };
    case "RETRY":
      if (!event.key) return state;
      return {
        key: event.key,
        attempt: state.key === event.key ? state.attempt + 1 : 1,
        status: "loading",
      };
    case "SUCCEED":
      if (state.key !== event.key || state.attempt !== event.attempt)
        return state;
      return {
        key: event.key,
        attempt: event.attempt,
        status: "ready",
        value: event.value,
      };
    case "FAIL":
      if (state.key !== event.key || state.attempt !== event.attempt)
        return state;
      return {
        key: event.key,
        attempt: event.attempt,
        status: "error",
        missing: event.missing,
        stale: event.stale,
      };
  }
}

export type ReferenceReaderState = {
  query: string;
  category: string;
  limit: number;
  viewport: "mobile" | "desktop";
  mobileTopicsOpen: boolean;
};

export type ReferenceReaderEvent =
  | { type: "SET_QUERY"; query: string }
  | { type: "SET_CATEGORY"; category: string }
  | { type: "SHOW_MORE" }
  | { type: "VIEWPORT_CHANGE"; desktop: boolean }
  | { type: "TOGGLE_MOBILE_TOPICS"; open: boolean }
  | { type: "SELECT_TOPIC" };

export function initialReferenceReaderState(): ReferenceReaderState {
  return {
    query: "",
    category: "",
    limit: REFERENCE_PAGE_SIZE,
    viewport: "mobile",
    mobileTopicsOpen: false,
  };
}

export function referenceTopicsOpen(state: ReferenceReaderState): boolean {
  return state.viewport === "desktop" || state.mobileTopicsOpen;
}

export function referenceReaderReducer(
  state: ReferenceReaderState,
  event: ReferenceReaderEvent,
): ReferenceReaderState {
  switch (event.type) {
    case "SET_QUERY":
      if (state.query === event.query && state.limit === REFERENCE_PAGE_SIZE)
        return state;
      return { ...state, query: event.query, limit: REFERENCE_PAGE_SIZE };
    case "SET_CATEGORY":
      if (
        state.category === event.category &&
        state.limit === REFERENCE_PAGE_SIZE
      )
        return state;
      return { ...state, category: event.category, limit: REFERENCE_PAGE_SIZE };
    case "SHOW_MORE":
      return { ...state, limit: state.limit + REFERENCE_PAGE_SIZE };
    case "VIEWPORT_CHANGE": {
      const viewport = event.desktop ? "desktop" : "mobile";
      if (
        state.viewport === viewport &&
        (!event.desktop || !state.mobileTopicsOpen)
      )
        return state;
      return {
        ...state,
        viewport,
        mobileTopicsOpen: event.desktop ? false : state.mobileTopicsOpen,
      };
    }
    case "TOGGLE_MOBILE_TOPICS":
      if (state.viewport !== "mobile" || state.mobileTopicsOpen === event.open)
        return state;
      return { ...state, mobileTopicsOpen: event.open };
    case "SELECT_TOPIC":
      return state.mobileTopicsOpen
        ? { ...state, mobileTopicsOpen: false }
        : state;
  }
}

export type ReferenceDirectoryState = {
  query: string;
  category: string;
};

export type ReferenceDirectoryEvent =
  | { type: "SET_QUERY"; query: string }
  | { type: "SET_CATEGORY"; category: string }
  | { type: "CLEAR" };

export function initialReferenceDirectoryState(
  initialQuery = "",
): ReferenceDirectoryState {
  return { query: initialQuery, category: "" };
}

export function referenceDirectoryReducer(
  state: ReferenceDirectoryState,
  event: ReferenceDirectoryEvent,
): ReferenceDirectoryState {
  switch (event.type) {
    case "SET_QUERY":
      return state.query === event.query ? state : { ...state, query: event.query };
    case "SET_CATEGORY":
      return state.category === event.category
        ? state
        : { ...state, category: event.category };
    case "CLEAR":
      return !state.query && !state.category ? state : { query: "", category: "" };
  }
}
