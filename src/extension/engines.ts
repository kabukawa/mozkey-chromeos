import type { InputMode } from "../session/ime.ts";

export const ENGINE_HIRAGANA = "mozkey_hiragana";
export const ENGINE_DIRECT = "mozkey_direct";

export function isMozkeyEngine(engineId: string): boolean {
  return engineId === ENGINE_HIRAGANA || engineId === ENGINE_DIRECT;
}

export function modeForEngine(engineId: string): InputMode | null {
  if (engineId === ENGINE_HIRAGANA) {
    return "hiragana";
  }
  if (engineId === ENGINE_DIRECT) {
    return "direct";
  }
  return null;
}

export function engineAfterDeactivate(activeEngineId: string | null, deactivatedId: string): string | null {
  if (activeEngineId === deactivatedId) {
    return null;
  }
  return activeEngineId;
}
