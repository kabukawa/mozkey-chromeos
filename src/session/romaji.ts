const TABLE: ReadonlyArray<readonly [string, string]> = [
  ["kya", "きゃ"], ["kyu", "きゅ"], ["kyo", "きょ"],
  ["sha", "しゃ"], ["shu", "しゅ"], ["sho", "しょ"],
  ["cha", "ちゃ"], ["chu", "ちゅ"], ["cho", "ちょ"],
  ["nya", "にゃ"], ["nyu", "にゅ"], ["nyo", "にょ"],
  ["hya", "ひゃ"], ["hyu", "ひゅ"], ["hyo", "ひょ"],
  ["mya", "みゃ"], ["myu", "みゅ"], ["myo", "みょ"],
  ["rya", "りゃ"], ["ryu", "りゅ"], ["ryo", "りょ"],
  ["gya", "ぎゃ"], ["gyu", "ぎゅ"], ["gyo", "ぎょ"],
  ["ja", "じゃ"], ["ju", "じゅ"], ["jo", "じょ"],
  ["bya", "びゃ"], ["byu", "びゅ"], ["byo", "びょ"],
  ["pya", "ぴゃ"], ["pyu", "ぴゅ"], ["pyo", "ぴょ"],
  ["shi", "し"], ["chi", "ち"], ["tsu", "つ"],
  ["ka", "か"], ["ki", "き"], ["ku", "く"], ["ke", "け"], ["ko", "こ"],
  ["sa", "さ"], ["si", "し"], ["su", "す"], ["se", "せ"], ["so", "そ"],
  ["ta", "た"], ["ti", "ち"], ["tu", "つ"], ["te", "て"], ["to", "と"],
  ["na", "な"], ["ni", "に"], ["nu", "ぬ"], ["ne", "ね"], ["no", "の"],
  ["ha", "は"], ["hi", "ひ"], ["hu", "ふ"], ["fu", "ふ"], ["he", "へ"], ["ho", "ほ"],
  ["ma", "ま"], ["mi", "み"], ["mu", "む"], ["me", "め"], ["mo", "も"],
  ["ya", "や"], ["yu", "ゆ"], ["yo", "よ"],
  ["ra", "ら"], ["ri", "り"], ["ru", "る"], ["re", "れ"], ["ro", "ろ"],
  ["wa", "わ"], ["wo", "を"], ["nn", "ん"],
  ["ga", "が"], ["gi", "ぎ"], ["gu", "ぐ"], ["ge", "げ"], ["go", "ご"],
  ["za", "ざ"], ["ji", "じ"], ["zu", "ず"], ["ze", "ぜ"], ["zo", "ぞ"],
  ["da", "だ"], ["di", "ぢ"], ["du", "づ"], ["de", "で"], ["do", "ど"],
  ["ba", "ば"], ["bi", "び"], ["bu", "ぶ"], ["be", "べ"], ["bo", "ぼ"],
  ["pa", "ぱ"], ["pi", "ぴ"], ["pu", "ぷ"], ["pe", "ぺ"], ["po", "ぽ"],
  ["a", "あ"], ["i", "い"], ["u", "う"], ["e", "え"], ["o", "お"],
  ["-", "ー"], [",", "、"], [".", "。"], ["[", "「"], ["]", "」"],
];

const SORTED = [...TABLE].sort((a, b) => b[0].length - a[0].length);

export type RomajiState = {
  readonly kana: string;
  readonly pending: string;
};

export function emptyRomaji(): RomajiState {
  return { kana: "", pending: "" };
}

export function pushRomaji(state: RomajiState, raw: string): RomajiState {
  const input = (state.pending + raw).toLowerCase();
  let kana = state.kana;
  let rest = input;
  while (rest.length > 0) {
    if (rest.length >= 2 && rest[0] === rest[1] && !"aeioun".includes(rest[0]!)) {
      kana += "っ";
      rest = rest.slice(1);
      continue;
    }
    if (rest[0] === "n" && rest.length >= 2 && !"aiueoyn".includes(rest[1]!)) {
      kana += "ん";
      rest = rest.slice(1);
      continue;
    }
    const match = SORTED.find(([romaji]) => rest.startsWith(romaji));
    if (match) {
      kana += match[1];
      rest = rest.slice(match[0].length);
      continue;
    }
    const prefix = SORTED.some(([romaji]) => romaji.startsWith(rest));
    if (prefix) {
      return { kana, pending: rest };
    }
    kana += rest[0];
    rest = rest.slice(1);
  }
  return { kana, pending: "" };
}

export function flushRomaji(state: RomajiState): RomajiState {
  if (state.pending === "n") {
    return { kana: state.kana + "ん", pending: "" };
  }
  return { kana: state.kana + state.pending, pending: "" };
}

export function displayRomaji(state: RomajiState): string {
  return state.kana + state.pending;
}
