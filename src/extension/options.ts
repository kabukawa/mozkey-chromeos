import { defaultSettings, parseSettings, type ImeSettings } from "../session/settings.ts";
import type { UserDictionaryEntry } from "../engine/types.ts";

const status = document.querySelector("#status");

async function load(): Promise<void> {
  const stored = await chrome.storage.local.get(["settings", "userDictionary"]);
  const settings = stored.settings ? parseSettings(stored.settings) : defaultSettings;
  setChecked("liveConversion", settings.liveConversion);
  setValue("liveDelayMs", String(settings.liveDelayMs));
  setValue("liveMinChars", String(settings.liveMinChars));
  setChecked("punctuationCommit", settings.punctuationCommit);
  setValue("punctuationChars", settings.punctuationChars);
  setChecked("vertical", settings.candidateWindow.vertical);
  setValue("pageSize", String(settings.candidateWindow.pageSize));
  setChecked("aiEnabled", settings.aiEnabled);
  setValue("aiTimeoutMs", String(settings.aiTimeoutMs));
  renderDictionary(parseDictionary(stored.userDictionary));
}

document.querySelector("#settings")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const settings: ImeSettings = parseSettings({
    liveConversion: isChecked("liveConversion"),
    liveDelayMs: Number(valueOf("liveDelayMs")),
    liveMinChars: Number(valueOf("liveMinChars")),
    punctuationCommit: isChecked("punctuationCommit"),
    punctuationChars: valueOf("punctuationChars"),
    candidateWindow: {
      vertical: isChecked("vertical"),
      pageSize: Number(valueOf("pageSize")),
      cursorVisible: true,
    },
    aiEnabled: isChecked("aiEnabled"),
    aiTimeoutMs: Number(valueOf("aiTimeoutMs")),
  });
  void chrome.storage.local.set({ settings }).then(() => {
    setStatus("設定を保存しました");
  });
});

document.querySelector("#dictionary-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const reading = valueOf("reading").trim();
  const word = valueOf("word").trim();
  if (!reading || !word) {
    return;
  }
  void chrome.storage.local.get("userDictionary").then((stored) => {
    const entries = parseDictionary(stored.userDictionary);
    entries.push({ reading, word });
    return chrome.storage.local.set({ userDictionary: entries });
  }).then(() => load());
});

function renderDictionary(entries: readonly UserDictionaryEntry[]): void {
  const list = document.querySelector("#dictionary");
  if (!list) {
    return;
  }
  list.replaceChildren();
  entries.forEach((entry, index) => {
    const item = document.createElement("li");
    item.textContent = `${entry.reading} → ${entry.word} `;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "削除";
    button.addEventListener("click", () => {
      const next = entries.filter((_, current) => current !== index);
      void chrome.storage.local.set({ userDictionary: next }).then(() => load());
    });
    item.append(button);
    list.append(item);
  });
}

function parseDictionary(value: unknown): UserDictionaryEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null) {
      return [];
    }
    const record = item as { reading?: unknown; word?: unknown };
    if (typeof record.reading === "string" && typeof record.word === "string") {
      return [{ reading: record.reading, word: record.word }];
    }
    return [];
  });
}

function setChecked(id: string, value: boolean): void {
  const input = document.querySelector(`#${id}`);
  if (input instanceof HTMLInputElement) {
    input.checked = value;
  }
}

function isChecked(id: string): boolean {
  const input = document.querySelector(`#${id}`);
  return input instanceof HTMLInputElement && input.checked;
}

function setValue(id: string, value: string): void {
  const input = document.querySelector(`#${id}`);
  if (input instanceof HTMLInputElement) {
    input.value = value;
  }
}

function valueOf(id: string): string {
  const input = document.querySelector(`#${id}`);
  return input instanceof HTMLInputElement ? input.value : "";
}

function setStatus(text: string): void {
  if (status) {
    status.textContent = text;
  }
}

const diagnosticToggle = document.querySelector("#diagnosticEnabled");
diagnosticToggle?.addEventListener("change", () => {
  const enabled = diagnosticToggle instanceof HTMLInputElement && diagnosticToggle.checked;
  void chrome.storage.local.set({ diagnosticEnabled: enabled });
});

document.querySelector("#mark-diagnostics")?.addEventListener("click", () => {
  const input = document.querySelector("#diagnostic-step");
  const label = input instanceof HTMLInputElement ? input.value.trim() : "";
  if (!label) {
    setStatus("手順の名前を入れてください");
    return;
  }
  void chrome.runtime.sendMessage({ mozkey: "diagnostic-mark", label }).then(() => {
    setStatus("手順の区切りを入れました");
  });
});

document.querySelector("#copy-diagnostics")?.addEventListener("click", () => {
  const text = document.querySelector("#diagnostics")?.textContent ?? "";
  void navigator.clipboard.writeText(text).then(() => setStatus("診断結果をコピーしました"));
});

document.querySelector("#clear-diagnostics")?.addEventListener("click", () => {
  void chrome.storage.local.set({ keyDiagnostics: [] }).then(() => renderDiagnostics([]));
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.keyDiagnostics) {
    renderDiagnostics(changes.keyDiagnostics.newValue);
  }
});

async function loadDiagnostics(): Promise<void> {
  const stored = await chrome.storage.local.get(["diagnosticEnabled", "keyDiagnostics"]);
  if (diagnosticToggle instanceof HTMLInputElement) {
    diagnosticToggle.checked = stored.diagnosticEnabled === true;
  }
  renderDiagnostics(stored.keyDiagnostics);
}

function renderDiagnostics(value: unknown): void {
  const target = document.querySelector("#diagnostics");
  if (!target) {
    return;
  }
  const entries = Array.isArray(value) ? value : [];
  target.textContent = entries.map(formatDiagnostic).join("\n");
}

function formatDiagnostic(value: unknown): string {
  if (typeof value !== "object" || value === null) {
    return "";
  }
  const entry = value as {
    kind?: unknown;
    type?: unknown;
    key?: unknown;
    code?: unknown;
    keyCode?: unknown;
    shiftKey?: unknown;
    ctrlKey?: unknown;
    altKey?: unknown;
    mode?: unknown;
    handled?: unknown;
    detail?: unknown;
  };
  if (entry.kind === "event") {
    return ["event", String(entry.type ?? ""), String(entry.detail ?? ""), String(entry.mode ?? "")]
      .filter((part) => part.length > 0)
      .join(" ");
  }
  return [
    String(entry.type ?? ""),
    String(entry.key ?? ""),
    String(entry.code ?? ""),
    entry.keyCode === "" || entry.keyCode === undefined ? "" : `keyCode=${String(entry.keyCode)}`,
    entry.shiftKey === true ? "Shift" : "",
    entry.ctrlKey === true ? "Ctrl" : "",
    entry.altKey === true ? "Alt" : "",
    String(entry.mode ?? ""),
    entry.handled === true ? "処理" : "素通し",
    String(entry.detail ?? ""),
  ]
    .filter((part) => part.length > 0)
    .join(" ");
}

async function loadShortcut(): Promise<void> {
  const target = document.querySelector("#shortcut-status");
  if (!target) {
    return;
  }
  const commands = await chrome.commands.getAll();
  const toggle = commands.find((command) => command.name === "toggle-input-mode");
  const shortcut = toggle?.shortcut?.trim() ?? "";
  target.textContent = shortcut.length > 0 ? `現在のショートカット: ${shortcut}` : "ショートカットは未設定です";
}

async function loadAiStats(): Promise<void> {
  const target = document.querySelector("#ai-stats");
  if (!target) {
    return;
  }
  try {
    const stats = (await chrome.runtime.sendMessage({ mozkey: "ai-stats" })) as {
      loadMs?: number | null;
      lastMs?: number | null;
      medianMs?: number | null;
      p95Ms?: number | null;
      count?: number;
      error?: string | null;
    };
    if (stats?.error) {
      target.textContent = `AI を読み込めませんでした: ${stats.error}`;
      return;
    }
    target.textContent = [
      `読み込み ${formatMs(stats?.loadMs)}`,
      `直前 ${formatMs(stats?.lastMs)}`,
      `中央値 ${formatMs(stats?.medianMs)}`,
      `p95 ${formatMs(stats?.p95Ms)}`,
      `回数 ${stats?.count ?? 0}`,
    ].join(" / ");
  } catch (cause) {
    target.textContent = cause instanceof Error ? cause.message : "計測を読めませんでした";
  }
}

function formatMs(value: number | null | undefined): string {
  return typeof value === "number" ? `${value} ms` : "未計測";
}

void load();
void loadDiagnostics();
void loadShortcut();
void loadAiStats();
