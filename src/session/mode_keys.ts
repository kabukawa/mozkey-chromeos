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

export function modeCommand(
  key: string,
  code?: string,
  keyCode?: number,
  direct = false,
): ModeCommand | null {
  const named = key === "\u0000" ? "" : key;
  if (TOGGLE_KEYS.has(named) || code === "Lang5" || keyCode === 243 || keyCode === 244) {
    return "toggle";
  }
  if (code === "Backquote" && (direct || (named !== "`" && named !== "~"))) {
    return "toggle";
  }
  if (
    named === "NonConvert" ||
    named === "Nonconvert" ||
    named === "Muhenkan" ||
    code === "NonConvert" ||
    keyCode === 29
  ) {
    return "nonconvert";
  }
  if (DIRECT_KEYS.has(named) || code === "Lang2") {
    return "direct";
  }
  if (HIRAGANA_KEYS.has(named) || code === "Lang1" || code === "KanaMode") {
    return "hiragana";
  }
  if (named === "Convert" || named === "Henkan" || code === "Convert" || keyCode === 28) {
    return "convert";
  }
  return null;
}
