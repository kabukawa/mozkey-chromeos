import assert from "node:assert/strict";
import test from "node:test";
import {
  ENGINE_DIRECT,
  ENGINE_HIRAGANA,
  engineAfterDeactivate,
  isMozkeyEngine,
  modeForEngine,
} from "../src/extension/engines.ts";

test("hiragana engine always starts in hiragana and direct engine starts in direct", () => {
  assert.equal(modeForEngine(ENGINE_HIRAGANA), "hiragana");
  assert.equal(modeForEngine(ENGINE_DIRECT), "direct");
  assert.equal(modeForEngine("mozkey"), null);
  assert.equal(isMozkeyEngine(ENGINE_HIRAGANA), true);
  assert.equal(isMozkeyEngine(ENGINE_DIRECT), true);
  assert.equal(isMozkeyEngine("mozkey"), false);
});

test("deactivating the previous engine does not clear the engine that already activated", () => {
  assert.equal(engineAfterDeactivate(ENGINE_HIRAGANA, ENGINE_HIRAGANA), null);
  assert.equal(engineAfterDeactivate(ENGINE_DIRECT, ENGINE_HIRAGANA), ENGINE_DIRECT);
  assert.equal(engineAfterDeactivate(null, ENGINE_DIRECT), null);
});
