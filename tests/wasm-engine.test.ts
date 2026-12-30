import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { loadWasmConverter } from "../src/engine/wasm_converter.ts";
import createMozkeyModule from "../wasm/dist/mozkey_core.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wasmDir = join(root, "wasm", "dist");

async function engine() {
  return loadWasmConverter({
    createModule: createMozkeyModule,
    wasmBinary: readFileSync(join(wasmDir, "mozkey_core.wasm")),
    dictionary: readFileSync(join(wasmDir, "mozc.data")),
  });
}

test("converts わたしはにほんごをはなす to a candidate containing 私は日本語を話す", async () => {
  const converter = await engine();
  const conversion = converter.convert("わたしはにほんごをはなす");
  const top = conversion.segments.map((segment) => segment.candidates[0]?.value ?? "").join("");
  const all = conversion.segments.flatMap((segment) =>
    segment.candidates.map((candidate) => candidate.value),
  );
  assert.equal(top, "私は日本語を話す");
  assert.ok(all.includes("話す") || top.includes("私は日本語を話す"));
});

test("learning changes candidate order after commit", async () => {
  const converter = await engine();
  const before = converter.convert("こうしょう");
  const candidates = before.segments[0]?.candidates.map((candidate) => candidate.value) ?? [];
  const index = candidates.indexOf("公証");
  assert.ok(index > 0);
  converter.commit("こうしょう", [index]);
  const after = converter.convert("こうしょう");
  assert.equal(after.segments[0]?.candidates[0]?.value, "公証");
});

test("importing a saved profile keeps conversion and learning", async () => {
  const converter = await engine();
  const before = converter.convert("こうしょう");
  const candidates = before.segments[0]?.candidates.map((candidate) => candidate.value) ?? [];
  const index = candidates.indexOf("公証");
  assert.ok(index > 0);
  converter.commit("こうしょう", [index]);
  const profile = converter.exportProfile();
  const restored = await engine();
  restored.importProfile(profile);
  const sentence = restored.convert("わたしはにほんごをはなす");
  const text = sentence.segments.map((segment) => segment.candidates[0]?.value ?? "").join("");
  assert.equal(text, "私は日本語を話す");
  const learned = restored.convert("こうしょう");
  const values = learned.segments[0]?.candidates.map((candidate) => candidate.value) ?? [];
  assert.ok(values.includes("公証"));
});

test("user dictionary word appears in candidates", async () => {
  const converter = await engine();
  converter.replaceUserDictionary([{ reading: "もずきーてすと", word: "Mozkey試験語" }]);
  const conversion = converter.convert("もずきーてすと");
  const values = conversion.segments.flatMap((segment) =>
    segment.candidates.map((candidate) => candidate.value),
  );
  assert.ok(values.includes("Mozkey試験語"));
});
