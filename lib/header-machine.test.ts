import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decodeHashTarget,
  headerReducer as reduce,
  initialHeaderState,
} from "./header-machine";

test("mobile menu opens only below desktop breakpoint and tracks focus intent by close reason", () => {
  let state = initialHeaderState("/");
  state = reduce(state, { type: "TOGGLE_MENU" });
  assert.equal(state.menu, "open");
  assert.equal(state.focusIntent.kind, "menuFirstLink");

  state = reduce(state, { type: "CLOSE_MENU", reason: "escape" });
  assert.equal(state.menu, "closed");
  assert.equal(state.focusIntent.kind, "menuToggle");

  state = reduce(state, { type: "TOGGLE_MENU" });
  state = reduce(state, { type: "CLOSE_MENU", reason: "blur" });
  assert.equal(state.menu, "closed");
  assert.equal(state.focusIntent.kind, "none");

  state = reduce(state, { type: "VIEWPORT_CHANGE", desktop: true });
  assert.equal(reduce(state, { type: "TOGGLE_MENU" }).menu, "closed");
});

test("route and same-page hash changes close the menu and safely decode targets", () => {
  let state = reduce(initialHeaderState("/"), { type: "TOGGLE_MENU" });
  state = reduce(state, {
    type: "PATH_CHANGED",
    pathname: "/services/ai/",
    hash: "#details",
  });
  assert.equal(state.menu, "closed");
  assert.deepEqual(state.focusIntent, {
    kind: "target",
    id: "details",
    timing: "sync",
    seq: state.focusSeq,
  });

  // Same pathname is a no-op; malformed URI fragments fall back to main.
  assert.equal(
    reduce(state, {
      type: "PATH_CHANGED",
      pathname: "/services/ai/",
      hash: "#other",
    }),
    state,
  );
  assert.equal(decodeHashTarget("#%E0%A4%A"), "main");

  state = reduce(state, { type: "SAME_PAGE_HASH", id: "enquire" });
  assert.deepEqual(state.focusIntent, {
    kind: "target",
    id: "enquire",
    timing: "frame",
    seq: state.focusSeq,
  });
});
