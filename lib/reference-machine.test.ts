import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REFERENCE_PAGE_SIZE,
  initialReferenceDirectoryState,
  initialReferenceReaderState,
  initialReferenceResourceState,
  referenceDirectoryReducer,
  referenceReaderReducer,
  referenceResourceReducer,
  referenceTopicsOpen,
} from "./reference-machine";

test("reference resource machine drops stale completions across keys and retries", () => {
  let state = initialReferenceResourceState<string>("url-1");
  state = referenceResourceReducer(state, {
    type: "SYNC_KEY",
    key: "url-2",
  });
  // Stale completion for url-1 or wrong attempt is ignored.
  assert.equal(
    referenceResourceReducer(state, {
      type: "SUCCEED",
      key: "url-1",
      attempt: 0,
      value: "old",
    }),
    state,
  );
  state = referenceResourceReducer(state, {
    type: "FAIL",
    key: "url-2",
    attempt: 0,
    missing: false,
    stale: false,
  });
  assert.equal(state.status, "error");

  state = referenceResourceReducer(state, { type: "RETRY", key: "url-2" });
  assert.equal(state.status, "loading");
  assert.equal(state.attempt, 1);
  assert.equal(
    referenceResourceReducer(state, {
      type: "SUCCEED",
      key: "url-2",
      attempt: 0,
      value: "stale-attempt",
    }),
    state,
  );
  state = referenceResourceReducer(state, {
    type: "SUCCEED",
    key: "url-2",
    attempt: 1,
    value: "fresh",
  });
  assert.deepEqual(state, {
    key: "url-2",
    attempt: 1,
    status: "ready",
    value: "fresh",
  });
});

test("reference reader resets page limit on filter edits and isolates desktop vs mobile disclosure", () => {
  let state = initialReferenceReaderState();
  state = referenceReaderReducer(state, { type: "SHOW_MORE" });
  assert.equal(state.limit, REFERENCE_PAGE_SIZE * 2);

  state = referenceReaderReducer(state, { type: "SET_QUERY", query: "sum" });
  assert.equal(state.limit, REFERENCE_PAGE_SIZE);

  state = referenceReaderReducer(state, {
    type: "TOGGLE_MOBILE_TOPICS",
    open: true,
  });
  assert.equal(referenceTopicsOpen(state), true);

  state = referenceReaderReducer(state, {
    type: "VIEWPORT_CHANGE",
    desktop: true,
  });
  assert.equal(referenceTopicsOpen(state), true);
  // Leaving desktop keeps mobile disclosure closed instead of inheriting stale open state.
  state = referenceReaderReducer(state, {
    type: "VIEWPORT_CHANGE",
    desktop: false,
  });
  assert.equal(referenceTopicsOpen(state), false);

  state = referenceReaderReducer(state, {
    type: "TOGGLE_MOBILE_TOPICS",
    open: true,
  });
  state = referenceReaderReducer(state, { type: "SELECT_TOPIC" });
  assert.equal(referenceTopicsOpen(state), false);
});

test("reference directory filter machine updates and clears query and category", () => {
  let dir = initialReferenceDirectoryState("py");
  dir = referenceDirectoryReducer(dir, {
    type: "SET_CATEGORY",
    category: "Languages",
  });
  assert.deepEqual(dir, { query: "py", category: "Languages" });
  dir = referenceDirectoryReducer(dir, { type: "CLEAR" });
  assert.deepEqual(dir, { query: "", category: "" });
});
