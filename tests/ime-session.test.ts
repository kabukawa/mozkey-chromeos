import assert from "node:assert/strict";
import test from "node:test";
import type { Conversion, Converter } from "../src/engine/types.ts";
import { ImeSession } from "../src/session/ime.ts";
import { defaultSettings } from "../src/session/settings.ts";
import { pushRomaji, emptyRomaji, flushRomaji } from "../src/session/romaji.ts";

class FakeConverter implements Converter {
  commits: Array<{ reading: string; choices: readonly number[] }> = [];
  convert(reading: string): Conversion {
    if (reading === "わたしはにほんごをはなす") {
      return {
        segments: [
          { reading, candidates: [{ value: "私は日本語を話す" }, { value: reading }] },
        ],
      };
    }
    return { segments: [{ reading, candidates: [{ value: reading }] }] };
  }
  commit(reading: string, choices: readonly number[]): void {
    this.commits.push({ reading, choices });
  }
  replaceUserDictionary(): void {}
  exportProfile() {
    return { files: {} };
  }
  importProfile(): void {}
}

function typeKeys(session: ImeSession, keys: string): string[] {
  const commits: string[] = [];
  for (const key of keys) {
    const view = session.handleKey({ key, type: "keydown" });
    if (view.commit) {
      commits.push(view.commit);
    }
  }
  return commits;
}

test("romaji becomes kana", () => {
  let state = emptyRomaji();
  for (const key of "watashi") {
    state = pushRomaji(state, key);
  }
  assert.equal(flushRomaji(state).kana, "わたし");
});

test("space converts and enter commits the candidate", () => {
  const session = new ImeSession(new FakeConverter(), {
    ...defaultSettings,
    liveConversion: false,
  });
  typeKeys(session, "watashihanihongowohanasu");
  const converted = session.handleKey({ key: " ", type: "keydown" });
  assert.equal(converted.composition, "私は日本語を話す");
  const committed = session.handleKey({ key: "Enter", type: "keydown" });
  assert.equal(committed.commit, "私は日本語を話す");
});

test("punctuation commit confirms the composition", () => {
  const session = new ImeSession(new FakeConverter(), {
    ...defaultSettings,
    liveConversion: false,
    punctuationCommit: true,
  });
  typeKeys(session, "tesuto");
  const view = session.handleKey({ key: ".", type: "keydown" });
  assert.equal(view.commit, "てすと。");
});

test("live conversion replaces the composition after the delay hook", () => {
  const session = new ImeSession(new FakeConverter(), {
    ...defaultSettings,
    liveConversion: true,
    liveMinChars: 2,
  });
  typeKeys(session, "watashihanihongowohanasu");
  const live = session.applyLiveConversion();
  assert.equal(live.composition, "私は日本語を話す");
});
