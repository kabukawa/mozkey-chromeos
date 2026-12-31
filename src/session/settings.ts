export type CandidateWindowSettings = {
  readonly vertical: boolean;
  readonly pageSize: number;
  readonly cursorVisible: boolean;
};

export type ImeSettings = {
  readonly liveConversion: boolean;
  readonly liveDelayMs: number;
  readonly liveMinChars: number;
  readonly punctuationCommit: boolean;
  readonly punctuationChars: string;
  readonly candidateWindow: CandidateWindowSettings;
  readonly aiEnabled: boolean;
  readonly aiTimeoutMs: number;
};

export const defaultSettings: ImeSettings = {
  liveConversion: true,
  liveDelayMs: 228,
  liveMinChars: 2,
  punctuationCommit: false,
  punctuationChars: "、。？！「」",
  candidateWindow: {
    vertical: true,
    pageSize: 9,
    cursorVisible: true,
  },
  aiEnabled: true,
  aiTimeoutMs: 400,
};

export function parseSettings(value: unknown): ImeSettings {
  if (typeof value !== "object" || value === null) {
    return defaultSettings;
  }
  const record = value as Record<string, unknown>;
  const windowValue = record.candidateWindow;
  const windowRecord =
    typeof windowValue === "object" && windowValue !== null
      ? (windowValue as Record<string, unknown>)
      : {};
  return {
    liveConversion:
      typeof record.liveConversion === "boolean"
        ? record.liveConversion
        : defaultSettings.liveConversion,
    liveDelayMs: clampInt(record.liveDelayMs, 0, 3000, defaultSettings.liveDelayMs),
    liveMinChars: clampInt(record.liveMinChars, 1, 20, defaultSettings.liveMinChars),
    punctuationCommit:
      typeof record.punctuationCommit === "boolean"
        ? record.punctuationCommit
        : defaultSettings.punctuationCommit,
    punctuationChars:
      typeof record.punctuationChars === "string" && record.punctuationChars.length > 0
        ? record.punctuationChars
        : defaultSettings.punctuationChars,
    candidateWindow: {
      vertical:
        typeof windowRecord.vertical === "boolean"
          ? windowRecord.vertical
          : defaultSettings.candidateWindow.vertical,
      pageSize: clampInt(
        windowRecord.pageSize,
        1,
        9,
        defaultSettings.candidateWindow.pageSize,
      ),
      cursorVisible:
        typeof windowRecord.cursorVisible === "boolean"
          ? windowRecord.cursorVisible
          : defaultSettings.candidateWindow.cursorVisible,
    },
    aiEnabled: typeof record.aiEnabled === "boolean" ? record.aiEnabled : defaultSettings.aiEnabled,
    aiTimeoutMs: clampInt(record.aiTimeoutMs, 50, 5000, defaultSettings.aiTimeoutMs),
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}
