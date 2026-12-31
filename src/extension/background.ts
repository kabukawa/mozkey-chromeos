import type { Conversion, Converter, ProfileSnapshot, UserDictionaryEntry } from "../engine/types.ts";
import { ImeSession, type ImeView } from "../session/ime.ts";
import { defaultSettings, parseSettings, type ImeSettings } from "../session/settings.ts";
import { engineAfterDeactivate, isMozkeyEngine, modeForEngine } from "./engines.ts";
import { ImeSurface } from "./ime_surface.ts";

class RemoteConverter implements Converter {
  private restored = false;

  async ready(): Promise<void> {
    await this.call({ mozkey: "engine", op: "ready" });
    if (this.restored) {
      return;
    }
    const stored = await chrome.storage.local.get(["profile", "userDictionary"]);
    const profile = parseProfile(stored.profile);
    if (profile) {
      await this.call({ mozkey: "engine", op: "importProfile", profile });
    }
    const entries = parseDictionary(stored.userDictionary);
    if (entries.length > 0) {
      await this.replaceUserDictionary(entries);
    }
    this.restored = true;
  }

  async convert(reading: string): Promise<Conversion> {
    const result = await this.call({ mozkey: "engine", op: "convert", reading });
    return result as Conversion;
  }

  async commit(reading: string, choices: readonly number[]): Promise<void> {
    const profile = await this.call({ mozkey: "engine", op: "commit", reading, choices });
    await chrome.storage.local.set({ profile });
  }

  async replaceUserDictionary(entries: readonly UserDictionaryEntry[]): Promise<void> {
    const profile = await this.call({
      mozkey: "engine",
      op: "replaceUserDictionary",
      entries,
    });
    await chrome.storage.local.set({ profile });
  }

  async exportProfile(): Promise<ProfileSnapshot> {
    return (await this.call({ mozkey: "engine", op: "exportProfile" })) as ProfileSnapshot;
  }

  importProfile(): void {}

  private async call(message: Record<string, unknown>): Promise<unknown> {
    let lastError = "engine did not answer";
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const result = await chrome.runtime.sendMessage(message);
        if (result && typeof result === "object" && "error" in result) {
          throw new Error(String((result as { error: unknown }).error));
        }
        if (result !== undefined) {
          return result;
        }
        lastError = "engine did not answer";
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(lastError);
  }
}

const converter = new RemoteConverter();
let session = new ImeSession(converter, defaultSettings);
let settings: ImeSettings = defaultSettings;
let keyChain: Promise<void> = Promise.resolve();
let engineStart: Promise<void> | null = null;
let diagnosticEnabled = false;
let diagnosticWrite: Promise<void> = Promise.resolve();
let candidateWindowVisible = false;
let activeEngineId: string | null = null;

const ime = chrome.input == null ? undefined : chrome.input.ime;
const surface = new ImeSurface({
  async commitText(contextId, text) {
    if (ime && engineIsActive()) {
      await ignoreInactive(() => ime.commitText({ contextID: contextId, text }));
    }
  },
  async clearComposition(contextId) {
    if (ime && engineIsActive()) {
      await ignoreInactive(() => ime.clearComposition({ contextID: contextId }));
    }
  },
  async setComposition(contextId, text) {
    if (ime && engineIsActive()) {
      await ignoreInactive(() => ime.setComposition({ contextID: contextId, text, cursor: text.length }));
    }
  },
  async showCandidates(contextId, view) {
    if (!ime || !engineIsActive()) {
      return;
    }
    if (!candidateWindowVisible) {
      void recordLifecycle("candidateWindow", "show");
      candidateWindowVisible = true;
    }
    await ignoreInactive(() =>
      ime.setCandidates({
        contextID: contextId,
        candidates: view.candidates.map((candidate, index) => ({
          candidate,
          id: index,
          label: String((index % settings.candidateWindow.pageSize) + 1),
          annotation: view.candidateNotes[index] || undefined,
        })),
      }),
    );
    await ignoreInactive(() =>
      ime.setCandidateWindowProperties({
        engineID: activeEngineId ?? "",
        properties: {
          visible: true,
          cursorVisible: settings.candidateWindow.cursorVisible,
          vertical: settings.candidateWindow.vertical,
          pageSize: settings.candidateWindow.pageSize,
          currentCandidateIndex: view.candidateIndex,
          totalCandidates: view.candidates.length,
          windowPosition: "composition",
        },
      }),
    );
    await ignoreInactive(() =>
      ime.setCursorPosition({
        contextID: contextId,
        candidateID: view.candidateIndex,
      }),
    );
  },
  async hideCandidateWindow() {
    if (!ime || !engineIsActive()) {
      return;
    }
    await ignoreInactive(() =>
      ime.setCandidateWindowProperties({
        engineID: activeEngineId ?? "",
        properties: { visible: false },
      }),
    );
    if (candidateWindowVisible) {
      void recordLifecycle("candidateWindow", "hide");
      candidateWindowVisible = false;
    }
  },
});

void chrome.storage.local.get(["settings", "diagnosticEnabled"]).then((stored) => {
  settings = parseSettings(stored.settings);
  session.setSettings(settings);
  diagnosticEnabled = stored.diagnosticEnabled === true;
});
void ensureEngine().catch(() => undefined);

chrome.runtime.onInstalled.addListener(() => {
  void ensureEngine().catch(() => undefined);
});

if (ime) {
  ime.onActivate.addListener((engineId) => {
    const mode = modeForEngine(engineId);
    if (mode === null) {
      return;
    }
    activeEngineId = engineId;
    void recordLifecycle("onActivate", engineId);
    keyChain = keyChain.then(async () => {
      if (activeEngineId !== engineId) {
        return;
      }
      surface.cancelLiveConversion();
      session.reset();
      await surface.dismiss();
      await ensureEngine();
      if (activeEngineId !== engineId) {
        return;
      }
      await session.setInputMode(mode);
      await applyCandidateWindow();
      await updateModeMenu();
    }).catch(() => undefined);
  });

  ime.onFocus.addListener((context) => {
    surface.focus(context.contextID);
    void recordLifecycle("onFocus", String(context.contextID));
    void ensureEngine().catch(() => undefined);
  });

  ime.onBlur.addListener((blurredId) => {
    void recordLifecycle("onBlur", String(blurredId));
    keyChain = keyChain.then(async () => {
      session.reset();
      await surface.blur();
    }).catch(() => undefined);
  });

  ime.onDeactivated.addListener((engineId) => {
    if (!isMozkeyEngine(engineId)) {
      return;
    }
    void recordLifecycle("onDeactivated", engineId);
    keyChain = keyChain.then(async () => {
      if (activeEngineId !== engineId) {
        activeEngineId = engineAfterDeactivate(activeEngineId, engineId);
        return;
      }
      session.reset();
      await surface.dismiss();
      activeEngineId = engineAfterDeactivate(activeEngineId, engineId);
    }).catch(() => undefined);
  });

  ime.onInputContextUpdate.addListener((context) => {
    void recordLifecycle("onInputContextUpdate", `${context.contextID} ${context.type ?? ""}`.trim());
  });

  ime.onMenuItemActivated.addListener((engineId, name) => {
    if (!isMozkeyEngine(engineId) || engineId !== activeEngineId) {
      return;
    }
    if (name !== "hiragana" && name !== "direct") {
      return;
    }
    keyChain = keyChain.then(async () => {
      surface.cancelLiveConversion();
      const view = await session.setInputMode(name);
      await render(view);
      await surface.dismiss();
      await updateModeMenu();
    }).catch(() => undefined);
  });

  ime.onReset.addListener(() => {
    void recordLifecycle("onReset", activeEngineId ?? "");
    keyChain = keyChain.then(async () => {
      session.reset();
      await surface.dismiss();
    }).catch(() => undefined);
  });

  ime.onCandidateClicked.addListener((engineId, candidateId) => {
    if (!isMozkeyEngine(engineId) || engineId !== activeEngineId || surface.currentContext() === null) {
      return;
    }
    keyChain = keyChain.then(async () => {
      const view = await session.clickCandidate(candidateId);
      if (view.handled) {
        await render(view);
      }
    });
  });

  ime.onKeyEvent.addListener((engineId, keyData, requestId) => {
    if (!isMozkeyEngine(engineId) || engineId !== activeEngineId || surface.currentContext() === null) {
      void recordDiagnostic(keyData, false, surface.currentContext() === null ? "contextなし" : "別エンジン");
      return false;
    }
    keyChain = keyChain
      .then(async () => {
        if (surface.currentContext() === null) {
          ime.keyEventHandled(requestId, false);
          return;
        }
        await ensureEngine();
        const modeBefore = session.currentInputMode();
        const view = await session.handleKey({
          key: keyData.key,
          code: keyData.code,
          keyCode: keyData.keyCode,
          type: keyData.type,
          shiftKey: keyData.shiftKey,
          ctrlKey: keyData.ctrlKey,
          altKey: keyData.altKey,
        });
        await recordDiagnostic(keyData, view.handled, view.showCandidates ? "候補表示" : "候補なし");
        if (!view.handled) {
          ime.keyEventHandled(requestId, false);
          return;
        }
        await render(view);
        if (view.showCandidates && settings.aiEnabled && view.candidateNotes[0] !== "AI") {
          void requestAiCandidate();
        }
        await updateModeMenu();
        if (session.currentInputMode() !== modeBefore) {
          await surface.dismiss();
        } else {
          scheduleLiveConversion();
        }
        ime.keyEventHandled(requestId, true);
      })
      .catch(() => {
        void recordDiagnostic(keyData, false, "処理失敗");
        ime.keyEventHandled(requestId, false);
      });
    return undefined;
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") {
    return;
  }
  if (changes.diagnosticEnabled) {
    diagnosticEnabled = changes.diagnosticEnabled.newValue === true;
  }
  if (changes.settings) {
    settings = parseSettings(changes.settings.newValue);
    session.setSettings(settings);
    void applyCandidateWindow().catch(() => undefined);
  }
  if (changes.userDictionary) {
    void converter.replaceUserDictionary(parseDictionary(changes.userDictionary.newValue));
  }
});

function scheduleLiveConversion(): void {
  surface.scheduleLiveConversion(settings.liveDelayMs, settings.liveConversion, async (generation) => {
    const view = await session.applyLiveConversion();
    if (view.handled && generation === surface.currentGeneration()) {
      await surface.render(view, generation);
    }
  });
}

async function render(view: ImeView): Promise<void> {
  await surface.render(view, surface.currentGeneration());
}

let aiInFlight = false;

async function requestAiCandidate(): Promise<void> {
  if (aiInFlight) {
    return;
  }
  aiInFlight = true;
  try {
    await requestAiCandidateNow();
  } finally {
    aiInFlight = false;
  }
}

async function requestAiCandidateNow(): Promise<void> {
  const reading = session.convertingReading();
  const contextId = surface.currentContext();
  const generation = surface.currentGeneration();
  if (!reading || contextId === null) {
    return;
  }
  try {
    await ensureOffscreenDocument();
    const result = (await chrome.runtime.sendMessage({
      mozkey: "ai",
      op: "convert",
      reading,
    })) as { text?: string; error?: string };
    if (result?.error || typeof result?.text !== "string") {
      return;
    }
    if (surface.currentContext() !== contextId || surface.currentGeneration() !== generation) {
      return;
    }
    const view = session.applyAiCandidate(reading, result.text);
    if (view && surface.currentGeneration() === generation) {
      await surface.render(view, generation);
    }
  } catch {
    return;
  }
}

chrome.commands.onCommand.addListener((command) => {
  if (command !== "toggle-input-mode") {
    return;
  }
  keyChain = keyChain.then(() => toggleInputMode()).catch(() => undefined);
});

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (isToggleRequest(message)) {
    keyChain = keyChain
      .then(() => toggleInputMode())
      .then(() => reply({ ok: true, mode: session.currentInputMode() }))
      .catch(() => reply({ ok: false }));
    return true;
  }
  if (isAiStatsRequest(message)) {
    void ensureOffscreenDocument()
      .then(() => chrome.runtime.sendMessage({ mozkey: "ai", op: "stats" }))
      .then((stats) => reply(stats))
      .catch((cause: unknown) => reply({ error: cause instanceof Error ? cause.message : String(cause) }));
    return true;
  }
  if (isRefreshRequest(message)) {
    void refreshImeUi()
      .then(() => reply({ ok: true, active: engineIsActive() }))
      .catch(() => reply({ ok: false }));
    return true;
  }
  if (!isDiagnosticMark(message)) {
    return;
  }
  void recordLifecycle("手順", message.label).then(() => reply({ ok: true }));
  return true;
});

async function toggleInputMode(): Promise<void> {
  surface.cancelLiveConversion();
  await ensureEngine();
  const next = session.currentInputMode() === "hiragana" ? "direct" : "hiragana";
  const view = await session.setInputMode(next);
  await recordLifecycle("command", next);
  await render(view);
  await surface.dismiss();
  await updateModeMenu();
}

async function refreshImeUi(): Promise<void> {
  await applyCandidateWindow();
  await updateModeMenu();
  await surface.dismiss();
}

async function updateModeMenu(): Promise<void> {
  if (!ime || !engineIsActive()) {
    return;
  }
  const mode = session.currentInputMode();
  await ignoreInactive(() => ime.setMenuItems({
    engineID: activeEngineId ?? "",
    items: [
      {
        id: "hiragana",
        label: "ひらがな",
        style: "radio",
        checked: mode === "hiragana",
      },
      {
        id: "direct",
        label: "直接入力",
        style: "radio",
        checked: mode === "direct",
      },
    ],
  }));
}

async function applyCandidateWindow(): Promise<void> {
  if (!ime || !engineIsActive()) {
    return;
  }
  await ignoreInactive(() =>
    ime.setCandidateWindowProperties({
      engineID: activeEngineId ?? "",
      properties: {
        vertical: settings.candidateWindow.vertical,
        pageSize: settings.candidateWindow.pageSize,
        cursorVisible: settings.candidateWindow.cursorVisible,
        windowPosition: "composition",
      },
    }),
  );
}

async function ignoreInactive(call: () => Promise<unknown>): Promise<void> {
  try {
    await call();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("not active") || message.includes("not available") || message.includes("Context is not active")) {
      return;
    }
    throw error;
  }
}

function ensureEngine(): Promise<void> {
  if (!engineStart) {
    engineStart = startEngine().catch((error: unknown) => {
      engineStart = null;
      throw error;
    });
  }
  return engineStart;
}

async function startEngine(): Promise<void> {
  await ensureOffscreenDocument();
  await converter.ready();
  void chrome.runtime.sendMessage({ mozkey: "ai", op: "load" }).catch(() => undefined);
}

async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) {
    return;
  }
  try {
    await chrome.offscreen.createDocument({
      url: "extension/offscreen.html",
      reasons: ["WORKERS"],
      justification: "Keep the conversion engine loaded after the service worker stops.",
    });
  } catch (error) {
    if (await hasOffscreenDocument()) {
      return;
    }
    throw error;
  }
}

async function hasOffscreenDocument(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
  });
  return contexts.length > 0;
}

async function recordDiagnostic(
  keyData: {
    key?: string;
    code?: string;
    keyCode?: number;
    type: "keydown" | "keyup";
    shiftKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
  },
  handled: boolean,
  detail: string,
): Promise<void> {
  if (!diagnosticEnabled) {
    return;
  }
  const rawKey = typeof keyData.key === "string" ? keyData.key : "";
  const entry = {
    kind: "key",
    type: keyData.type,
    key: rawKey.length === 1 ? "文字" : rawKey === "" || rawKey === "\u0000" ? "(なし)" : rawKey,
    code: keyData.code ?? "",
    keyCode: typeof keyData.keyCode === "number" ? keyData.keyCode : "",
    shiftKey: keyData.shiftKey === true,
    ctrlKey: keyData.ctrlKey === true,
    altKey: keyData.altKey === true,
    mode: session.currentInputMode(),
    handled,
    detail,
  };
  await appendDiagnostic(entry);
}

async function recordLifecycle(event: string, detail: string): Promise<void> {
  if (!diagnosticEnabled) {
    return;
  }
  await appendDiagnostic({
    kind: "event",
    type: event,
    key: "",
    code: "",
    mode: session.currentInputMode(),
    handled: false,
    detail,
  });
}

async function appendDiagnostic(entry: Record<string, unknown>): Promise<void> {
  diagnosticWrite = diagnosticWrite.then(async () => {
    const stored = await chrome.storage.local.get("keyDiagnostics");
    const previous = Array.isArray(stored.keyDiagnostics) ? stored.keyDiagnostics : [];
    const next = [...previous, entry].slice(-300);
    await chrome.storage.local.set({ keyDiagnostics: next });
  });
  await diagnosticWrite;
}

function engineIsActive(): boolean {
  return activeEngineId !== null && isMozkeyEngine(activeEngineId);
}

function isAiStatsRequest(message: unknown): message is { mozkey: "ai-stats" } {
  if (typeof message !== "object" || message === null) {
    return false;
  }
  return (message as { mozkey?: unknown }).mozkey === "ai-stats";
}

function isRefreshRequest(message: unknown): message is { mozkey: "refresh-ime-ui" } {
  if (typeof message !== "object" || message === null) {
    return false;
  }
  return (message as { mozkey?: unknown }).mozkey === "refresh-ime-ui";
}

function isToggleRequest(message: unknown): message is { mozkey: "toggle-input-mode" } {
  if (typeof message !== "object" || message === null) {
    return false;
  }
  return (message as { mozkey?: unknown }).mozkey === "toggle-input-mode";
}

function isDiagnosticMark(message: unknown): message is { mozkey: "diagnostic-mark"; label: string } {
  if (typeof message !== "object" || message === null) {
    return false;
  }
  const record = message as { mozkey?: unknown; label?: unknown };
  return record.mozkey === "diagnostic-mark" && typeof record.label === "string" && record.label.length > 0;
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
