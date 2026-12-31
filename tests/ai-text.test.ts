import assert from "node:assert/strict";
import test from "node:test";
import { hiraganaToKatakana, nagamochiPrompt, summarizeLatencies } from "../src/engine/ai_text.ts";
import type { Conversion, Converter } from "../src/engine/types.ts";
import { ImeSession } from "../src/session/ime.ts";
import { defaultSettings } from "../src/session/settings.ts";

class FakeConverter implements Converter {
  convert(reading: string): Conversion {
    return {
      segments: [{ reading, candidates: [{ value: "私は日本語を話す" }, { value: reading }] }],
    };
  }
  commit(): void {}
  replaceUserDictionary(): void {}
  exportProfile() {
    return { files: {} };
  }
  importProfile(): void {}
}

test("nagamochi prompt uses katakana and the conversion markers", () => {
  assert.equal(hiraganaToKatakana("わたし"), "ワタシ");
  assert.equal(nagamochiPrompt("わたし"), "\uEE02\uEE00ワタシ\uEE01");
});

test("latency summary reports median and p95 without storing text", () => {
  assert.deepEqual(summarizeLatencies([]), { count: 0, medianMs: null, p95Ms: null });
  assert.deepEqual(summarizeLatencies([100, 400, 200, 300]), {
    count: 4,
    medianMs: 200,
    p95Ms: 400,
  });
});

test("AI candidate is inserted above Mozc candidates and is not duplicated", async () => {
  const session = new ImeSession(new FakeConverter(), defaultSettings);
  for (const key of "watashi") {
    await session.handleKey({ key, type: "keydown" });
  }
  const converted = await session.handleKey({ key: " ", code: "Space", type: "keydown" });
  assert.equal(converted.candidates[0], "私は日本語を話す");
  const reading = session.convertingReading();
  assert.ok(reading);
  const inserted = session.applyAiCandidate(reading, "わたしは日本語を話す");
  assert.equal(inserted?.candidates[0], "わたしは日本語を話す");
  assert.equal(inserted?.candidateNotes[0], "AI");
  assert.equal(inserted?.candidates[1], "私は日本語を話す");
  assert.equal(session.applyAiCandidate(reading, "別の結果"), null);

  const same = new ImeSession(new FakeConverter(), defaultSettings);
  for (const key of "watashi") {
    await same.handleKey({ key, type: "keydown" });
  }
  await same.handleKey({ key: " ", code: "Space", type: "keydown" });
  const sameReading = same.convertingReading();
  assert.ok(sameReading);
  assert.equal(same.applyAiCandidate(sameReading, "私は日本語を話す"), null);
});

test("live conversion does not insert an AI candidate", async () => {
  const session = new ImeSession(new FakeConverter(), defaultSettings);
  for (const key of "watashi") {
    await session.handleKey({ key, type: "keydown" });
  }
  const live = await session.applyLiveConversion();
  assert.equal(live.showCandidates, false);
  assert.equal(session.convertingReading(), null);
});
