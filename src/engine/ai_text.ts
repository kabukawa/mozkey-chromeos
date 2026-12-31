export function hiraganaToKatakana(reading: string): string {
  return [...reading]
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      if (code >= 0x3041 && code <= 0x3096) {
        return String.fromCodePoint(code + 0x60);
      }
      return char;
    })
    .join("");
}

export function nagamochiPrompt(reading: string): string {
  return `\uEE02\uEE00${hiraganaToKatakana(reading)}\uEE01`;
}

export function cleanAiText(text: string): string {
  return text.replaceAll("\u0000", "").replace(/<\/s>[\s\S]*$/, "").trim();
}

export type LatencySummary = {
  readonly count: number;
  readonly medianMs: number | null;
  readonly p95Ms: number | null;
};

export function summarizeLatencies(samples: readonly number[]): LatencySummary {
  if (samples.length === 0) {
    return { count: 0, medianMs: null, p95Ms: null };
  }
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    count: sorted.length,
    medianMs: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
  };
}

function percentile(sorted: readonly number[], fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] ?? 0;
}
