export type HeaderFocusIntent =
  | { kind: "none" }
  | { kind: "menuFirstLink"; seq: number }
  | { kind: "menuToggle"; seq: number }
  | { kind: "target"; id: string; timing: "sync" | "frame"; seq: number };

export type HeaderState = {
  menu: "closed" | "open";
  desktop: boolean;
  pathname: string;
  focusSeq: number;
  focusIntent: HeaderFocusIntent;
};

export type HeaderEvent =
  | { type: "TOGGLE_MENU" }
  | { type: "CLOSE_MENU"; reason: "escape" | "blur" | "navigate" }
  | { type: "VIEWPORT_CHANGE"; desktop: boolean }
  | { type: "PATH_CHANGED"; pathname: string; hash: string }
  | { type: "SAME_PAGE_HASH"; id: string };

export function decodeHashTarget(hash: string): string {
  if (!hash) return "main";
  try {
    return decodeURIComponent(hash.slice(1)) || "main";
  } catch {
    return "main";
  }
}

export function initialHeaderState(pathname: string): HeaderState {
  return {
    menu: "closed",
    desktop: false,
    pathname,
    focusSeq: 0,
    focusIntent: { kind: "none" },
  };
}

export function headerReducer(
  state: HeaderState,
  event: HeaderEvent,
): HeaderState {
  switch (event.type) {
    case "TOGGLE_MENU": {
      if (state.menu === "open") {
        return { ...state, menu: "closed", focusIntent: { kind: "none" } };
      }
      if (state.desktop) return state;
      const focusSeq = state.focusSeq + 1;
      return {
        ...state,
        menu: "open",
        focusSeq,
        focusIntent: { kind: "menuFirstLink", seq: focusSeq },
      };
    }
    case "CLOSE_MENU": {
      if (state.menu === "closed") return state;
      if (event.reason === "escape") {
        const focusSeq = state.focusSeq + 1;
        return {
          ...state,
          menu: "closed",
          focusSeq,
          focusIntent: { kind: "menuToggle", seq: focusSeq },
        };
      }
      return { ...state, menu: "closed", focusIntent: { kind: "none" } };
    }
    case "VIEWPORT_CHANGE": {
      if (
        state.desktop === event.desktop &&
        (!event.desktop || state.menu === "closed")
      ) {
        return state;
      }
      return {
        ...state,
        desktop: event.desktop,
        menu: event.desktop ? "closed" : state.menu,
        focusIntent: event.desktop ? { kind: "none" } : state.focusIntent,
      };
    }
    case "PATH_CHANGED": {
      if (state.pathname === event.pathname) return state;
      const focusSeq = state.focusSeq + 1;
      return {
        ...state,
        menu: "closed",
        pathname: event.pathname,
        focusSeq,
        focusIntent: {
          kind: "target",
          id: decodeHashTarget(event.hash),
          timing: "sync",
          seq: focusSeq,
        },
      };
    }
    case "SAME_PAGE_HASH": {
      const focusSeq = state.focusSeq + 1;
      return {
        ...state,
        menu: "closed",
        focusSeq,
        focusIntent: {
          kind: "target",
          id: event.id || "main",
          timing: "frame",
          seq: focusSeq,
        },
      };
    }
  }
}
