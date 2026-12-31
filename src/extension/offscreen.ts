import createMozkeyModule from "../wasm/mozkey_core.js";
import { loadWasmConverter } from "../engine/wasm_converter.ts";
import type { Converter, ProfileSnapshot, UserDictionaryEntry } from "../engine/types.ts";
import { aiStats, convertReading, ensureAi } from "./ai_runtime.ts";

type EngineRequest =
  | { readonly mozkey: "engine"; readonly op: "ready" }
  | { readonly mozkey: "engine"; readonly op: "convert"; readonly reading: string }
  | {
      readonly mozkey: "engine";
      readonly op: "commit";
      readonly reading: string;
      readonly choices: readonly number[];
    }
  | {
      readonly mozkey: "engine";
      readonly op: "replaceUserDictionary";
      readonly entries: readonly UserDictionaryEntry[];
    }
  | { readonly mozkey: "engine"; readonly op: "exportProfile" }
  | {
      readonly mozkey: "engine";
      readonly op: "importProfile";
      readonly profile: ProfileSnapshot;
    };

let converter: Converter | null = null;
let ready: Promise<void> | null = null;
let profileImported = false;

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
  const wasmBinary = await fetch(chrome.runtime.getURL("wasm/mozkey_core.wasm")).then(
    (response) => response.arrayBuffer(),
  );
  const dictionaryBuffer = await fetch(chrome.runtime.getURL("wasm/mozc.data")).then(
    (response) => response.arrayBuffer(),
  );
  converter = await loadWasmConverter({
    createModule: createMozkeyModule,
    wasmBinary,
    dictionary: new Uint8Array(dictionaryBuffer),
  });
  (globalThis as { mozkeyEngineReady?: boolean }).mozkeyEngineReady = true;
}

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (isAiRequest(message)) {
    void handleAi(message).then(reply, (cause: unknown) => {
      reply({ error: cause instanceof Error ? cause.message : String(cause) });
    });
    return true;
  }
  if (!isEngineRequest(message)) {
    return;
  }
  void handle(message).then(reply, (error: unknown) => {
    reply({ error: error instanceof Error ? error.message : String(error) });
  });
  return true;
});

async function handle(message: EngineRequest): Promise<unknown> {
  await ensureReady();
  if (!converter) {
    throw new Error("engine is not ready");
  }
  switch (message.op) {
    case "ready":
      return { ok: true };
    case "convert":
      return converter.convert(message.reading);
    case "commit":
      converter.commit(message.reading, message.choices);
      return converter.exportProfile();
    case "replaceUserDictionary":
      converter.replaceUserDictionary(message.entries);
      return converter.exportProfile();
    case "importProfile":
      if (profileImported) {
        return { ok: true };
      }
      converter.importProfile(message.profile);
      profileImported = true;
      return { ok: true };
    case "exportProfile":
      return converter.exportProfile();
    default: {
      const exhaustive: never = message;
      return exhaustive;
    }
  }
}

void ensureReady();

type AiRequest =
  | { readonly mozkey: "ai"; readonly op: "load" }
  | { readonly mozkey: "ai"; readonly op: "convert"; readonly reading: string }
  | { readonly mozkey: "ai"; readonly op: "stats" };

async function handleAi(message: AiRequest): Promise<unknown> {
  switch (message.op) {
    case "load":
      await ensureAi();
      return aiStats();
    case "convert":
      return convertReading(message.reading);
    case "stats":
      return aiStats();
    default: {
      const exhaustive: never = message;
      return exhaustive;
    }
  }
}

function isAiRequest(value: unknown): value is AiRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    "mozkey" in value &&
    (value as { mozkey?: unknown }).mozkey === "ai" &&
    "op" in value
  );
}

function isEngineRequest(value: unknown): value is EngineRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    "mozkey" in value &&
    (value as { mozkey?: unknown }).mozkey === "engine" &&
    "op" in value
  );
}

