export type ModeCommand = "toggle" | "direct" | "hiragana" | "convert" | "nonconvert";

const TOGGLE_KEYS = new Set([
  "ZenkakuHankaku",
  "Hankaku",
  "Zenkaku",
  "KanjiMode",
]);

const DIRECT_KEYS = new Set(["Alphanumeric", "Eisu", "Romaji", "Lang2"]);

const HIRAGANA_KEYS = new Set([
  "Hiragana",
  "HiraganaKatakana",
  "KanaMode",
  "Katakana",
  "Lang1",
]);

export function modeCommand(key: string, code?: string): ModeCommand | null {
  if (TOGGLE_KEYS.has(key) || code === "Lang5") {
    return "toggle";
  }
  if (code === "Backquote" && key !== "`" && key !== "~") {
    return "toggle";
  }
  if (key === "NonConvert" || code === "NonConvert") {
    return "nonconvert";
  }
  if (DIRECT_KEYS.has(key) || code === "Lang2") {
    return "direct";
  }
  if (HIRAGANA_KEYS.has(key) || code === "Lang1" || code === "KanaMode") {
    return "hiragana";
  }
  if (key === "Convert" || code === "Convert") {
    return "convert";
  }
  return null;
}
