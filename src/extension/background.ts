import createMozkeyModule from "../wasm/mozkey_core.js";
import { loadWasmConverter } from "../engine/wasm_converter.ts";
import type { Converter, ProfileSnapshot, UserDictionaryEntry } from "../engine/types.ts";
import { ImeSession, type ImeView } from "../session/ime.ts";
import { defaultSettings, parseSettings, type ImeSettings } from "../session/settings.ts";

const ENGINE_ID = "mozkey";

let converter: Converter | null = null;
let session: ImeSession | null = null;
let settings: ImeSettings = defaultSettings;
let contextId: number | null = null;
let ready: Promise<void> | null = null;
let liveTimer: ReturnType<typeof setTimeout> | null = null;

function ensureReady(): Promise<void> {
  if (!ready) {
    ready = boot().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    (globalThis as { mozkeyEngineError?: string }).mozkeyEngineError = message;
    throw error;
  });
  }
  return ready;
}

async function boot(): Promise<void> {
  const stored = await chrome.storage.local.get([
    "settings",
    "profile",
    "userDictionary",
  ]);
  settings = parseSettings(stored.settings);
  const wasmBinary = await fetch(chrome.runtime.getURL("wasm/mozkey_core.wasm")).then(
    (response) => response.arrayBuffer(),
  );
  const dictionaryBuffer = await fetch(chrome.runtime.getURL("wasm/mozc.data")).then(
    (response) => response.arrayBuffer(),
  );
  const dictionary = new Uint8Array(dictionaryBuffer);
  const profile = parseProfile(stored.profile);
  converter = await loadWasmConverter({
    createModule: createMozkeyModule,
    wasmBinary,
    dictionary,
    profile,
  });
  (globalThis as { mozkeyEngineReady?: boolean }).mozkeyEngineReady = true;
  const entries = parseDictionary(stored.userDictionary);
  if (entries.length > 0) {
    converter.replaceUserDictionary(entries);
  }
  session = new ImeSession(converter, settings);
}

chrome.runtime.onInstalled.addListener(() => {
  void ensureReady();
});

void ensureReady();

const ime = chrome.input == null ? undefined : chrome.input.ime;
if (ime) {
  ime.onActivate.addListener((engineId) => {
    if (engineId !== ENGINE_ID) {
      return;
    }
    void ensureReady().then(() => applyCandidateWindow());
  });

  ime.onFocus.addListener((context) => {
    contextId = context.contextID;
  });

  ime.onBlur.addListener(() => {
    contextId = null;
    session?.reset();
  });

  ime.onReset.addListener(() => {
    session?.reset();
    if (contextId !== null) {
      void ime.clearComposition({ contextID: contextId });
    }
  });

  ime.onKeyEvent.addListener((engineId, keyData) => {
    if (engineId !== ENGINE_ID || contextId === null) {
      return false;
    }
    if (!session) {
      void ensureReady();
      return false;
    }
    const view = session.handleKey({
      key: keyData.key,
      type: keyData.type,
      shiftKey: keyData.shiftKey,
      ctrlKey: keyData.ctrlKey,
      altKey: keyData.altKey,
    });
    if (!view.handled) {
      return false;
    }
    void render(view);
    scheduleLiveConversion();
    return true;
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") {
    return;
  }
  if (changes.settings) {
    settings = parseSettings(changes.settings.newValue);
    session?.setSettings(settings);
    void applyCandidateWindow();
  }
  if (changes.userDictionary && converter) {
    converter.replaceUserDictionary(parseDictionary(changes.userDictionary.newValue));
    void persistProfile();
  }
});

function scheduleLiveConversion(): void {
  if (liveTimer) {
    clearTimeout(liveTimer);
    liveTimer = null;
  }
  if (!settings.liveConversion || !session) {
    return;
  }
  liveTimer = setTimeout(() => {
    if (!session) {
      return;
    }
    const view = session.applyLiveConversion();
    if (view.handled) {
      void render(view);
    }
  }, settings.liveDelayMs);
}

async function render(view: ImeView): Promise<void> {
  if (contextId === null || !ime) {
    return;
  }
  if (view.commit !== null) {
    await ime.commitText({ contextID: contextId, text: view.commit });
    await persistProfile();
  }
  if (view.composition.length === 0) {
    await ime.clearComposition({ contextID: contextId });
  } else {
    await ime.setComposition({
      contextID: contextId,
      text: view.composition,
      cursor: view.composition.length,
    });
  }
  if (view.showCandidates) {
    await ime.setCandidates({
      contextID: contextId,
      candidates: view.candidates.map((candidate, index) => ({
        candidate,
        id: index,
        label: String(index + 1),
      })),
    });
    await ime.setCandidateWindowProperties({
      engineID: ENGINE_ID,
      properties: {
        visible: true,
        cursorVisible: settings.candidateWindow.cursorVisible,
        vertical: settings.candidateWindow.vertical,
        pageSize: settings.candidateWindow.pageSize,
        currentCandidateIndex: view.candidateIndex,
        windowPosition: "composition",
      },
    });
  } else {
    await ime.setCandidateWindowProperties({
      engineID: ENGINE_ID,
      properties: { visible: false },
    });
  }
}

async function applyCandidateWindow(): Promise<void> {
  if (!ime) {
    return;
  }
  await ime.setCandidateWindowProperties({
    engineID: ENGINE_ID,
    properties: {
      vertical: settings.candidateWindow.vertical,
      pageSize: settings.candidateWindow.pageSize,
      cursorVisible: settings.candidateWindow.cursorVisible,
      windowPosition: "composition",
    },
  });
}

async function persistProfile(): Promise<void> {
  if (!converter) {
    return;
  }
  await chrome.storage.local.set({ profile: converter.exportProfile() });
}

function parseProfile(value: unknown): ProfileSnapshot | undefined {
  if (typeof value !== "object" || value === null || !("files" in value)) {
    return undefined;
  }
  const files = (value as { files: unknown }).files;
  if (typeof files !== "object" || files === null) {
    return undefined;
  }
  const parsed: Record<string, string> = {};
  for (const [key, encoded] of Object.entries(files)) {
    if (typeof encoded === "string") {
      parsed[key] = encoded;
    }
  }
  return { files: parsed };
}

function parseDictionary(value: unknown): UserDictionaryEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const entries: UserDictionaryEntry[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const record = item as { reading?: unknown; word?: unknown };
    if (typeof record.reading === "string" && typeof record.word === "string") {
      entries.push({ reading: record.reading, word: record.word });
    }
  }
  return entries;
}
