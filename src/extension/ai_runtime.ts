import { cleanAiText, nagamochiPrompt, summarizeLatencies } from "../engine/ai_text.ts";

type NagamochiModule = {
  FS: { writeFile(path: string, data: Uint8Array): void };
  _malloc(size: number): number;
  _free(ptr: number): void;
  _nagamochi_load(path: number): number;
  _nagamochi_convert(prompt: number): number;
  lengthBytesUTF8(text: string): number;
  stringToUTF8(text: string, ptr: number, max: number): void;
  UTF8ToString(ptr: number): string;
};

export type AiStats = {
  readonly loadMs: number | null;
  readonly lastMs: number | null;
  readonly medianMs: number | null;
  readonly p95Ms: number | null;
  readonly count: number;
  readonly error: string | null;
};

let loading: Promise<void> | null = null;
let runtime: NagamochiModule | null = null;
let loadMs: number | null = null;
let lastMs: number | null = null;
let error: string | null = null;
const samples: number[] = [];

export function aiStats(): AiStats {
  const summary = summarizeLatencies(samples);
  return {
    loadMs,
    lastMs,
    medianMs: summary.medianMs,
    p95Ms: summary.p95Ms,
    count: summary.count,
    error,
  };
}

export function ensureAi(): Promise<void> {
  if (!loading) {
    loading = loadModel().catch((cause: unknown) => {
      error = cause instanceof Error ? cause.message : String(cause);
      loading = null;
      throw cause;
    });
  }
  return loading;
}

export async function convertReading(reading: string): Promise<{ text: string; ms: number }> {
  await ensureAi();
  if (!runtime) {
    throw new Error(error ?? "AI model is not loaded");
  }
  const prompt = nagamochiPrompt(reading);
  const promptPtr = runtime._malloc(runtime.lengthBytesUTF8(prompt) + 1);
  runtime.stringToUTF8(prompt, promptPtr, runtime.lengthBytesUTF8(prompt) + 1);
  const started = performance.now();
  const resultPtr = runtime._nagamochi_convert(promptPtr);
  const ms = Math.round(performance.now() - started);
  const text = cleanAiText(runtime.UTF8ToString(resultPtr));
  runtime._free(promptPtr);
  lastMs = ms;
  samples.push(ms);
  if (samples.length > 100) {
    samples.shift();
  }
  return { text, ms };
}

async function loadModel(): Promise<void> {
  const started = performance.now();
  const imported = (await import(chrome.runtime.getURL("ai/nagamochi.js"))) as {
    default: () => Promise<NagamochiModule>;
  };
  const module = await imported.default();
  const response = await fetch(chrome.runtime.getURL("ai/nagamochi-Q5_K_M.gguf"));
  if (!response.ok) {
    throw new Error("AI model is missing");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  module.FS.writeFile("/nagamochi.gguf", bytes);
  const pathPtr = module._malloc(32);
  module.stringToUTF8("/nagamochi.gguf", pathPtr, 32);
  const status = module._nagamochi_load(pathPtr);
  module._free(pathPtr);
  if (status !== 0) {
    throw new Error(`AI model load failed: ${status}`);
  }
  runtime = module;
  loadMs = Math.round(performance.now() - started);
  error = null;
}
