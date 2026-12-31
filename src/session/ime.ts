import type { Conversion, Converter, CorrectionStage } from "../engine/types.ts";
import { identityCorrection } from "../engine/types.ts";
import {
  displayRomaji,
  emptyRomaji,
  flushRomaji,
  pushRomaji,
  type RomajiState,
} from "./romaji.ts";
import type { ImeSettings } from "./settings.ts";
import { modeCommand } from "./mode_keys.ts";

export type InputMode = "hiragana" | "direct";

export type KeyInput = {
  readonly key: string;
  readonly code?: string;
  readonly keyCode?: number;
  readonly type: "keydown" | "keyup";
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
};

export type ImeView = {
  readonly handled: boolean;
  readonly composition: string;
  readonly commit: string | null;
  readonly candidates: readonly string[];
  readonly candidateIndex: number;
  readonly showCandidates: boolean;
  readonly candidateNotes: readonly string[];
};

type Mode =
  | { readonly kind: "idle" }
  | { readonly kind: "composing"; readonly romaji: RomajiState; readonly live: string | null }
  | {
      readonly kind: "converting";
      readonly reading: string;
      readonly conversion: Conversion;
      readonly segment: number;
      readonly choice: readonly number[];
      readonly aiText: string | null;
    };

export class ImeSession {
  private mode: Mode = { kind: "idle" };
  private inputMode: InputMode = "hiragana";

  private readonly converter: Converter;
  private settings: ImeSettings;
  private readonly correction: CorrectionStage;

  constructor(
    converter: Converter,
    settings: ImeSettings,
    correction: CorrectionStage = identityCorrection,
  ) {
    this.converter = converter;
    this.settings = settings;
    this.correction = correction;
  }

  setSettings(settings: ImeSettings): void {
    this.settings = settings;
  }

  currentInputMode(): InputMode {
    return this.inputMode;
  }

  reset(): ImeView {
    this.mode = { kind: "idle" };
    return view(false, "", null, [], 0, false);
  }

  async setInputMode(next: InputMode): Promise<ImeView> {
    if (next === this.inputMode && this.mode.kind === "idle") {
      return this.snapshot(true);
    }
    const commit = await this.commitPending();
    this.inputMode = next;
    return view(true, "", commit, [], 0, false);
  }

  async clickCandidate(candidateId: number): Promise<ImeView> {
    if (this.mode.kind !== "converting") {
      return this.snapshot(false);
    }
    const choice = [...this.mode.choice];
    const size = this.mode.conversion.segments[this.mode.segment]?.candidates.length ?? 0;
    if (candidateId < 0 || candidateId >= size) {
      return this.snapshot(true);
    }
    choice[this.mode.segment] = candidateId;
    this.mode = { ...this.mode, choice };
    return this.commitConversion(this.mode);
  }

  async handleKey(input: KeyInput): Promise<ImeView> {
    if (input.type !== "keydown") {
      return this.snapshot(this.shouldSwallowKeyUp(input));
    }
    if (input.ctrlKey || input.altKey) {
      return this.snapshot(false);
    }
    const command = modeCommand(
      input.key,
      input.code,
      input.keyCode,
      this.inputMode === "direct",
    );
    if (command) {
      return this.onModeKey(command);
    }
    if (this.inputMode === "direct") {
      return this.snapshot(false);
    }
    switch (this.mode.kind) {
      case "idle":
        return this.onIdle(input);
      case "composing":
        return this.onComposing(input, this.mode);
      case "converting":
        return this.onConverting(input, this.mode);
      default: {
        const exhaustive: never = this.mode;
        return exhaustive;
      }
    }
  }

  private async onModeKey(command: "toggle" | "direct" | "hiragana" | "convert" | "nonconvert"): Promise<ImeView> {
    switch (command) {
      case "toggle":
        return this.setInputMode(this.inputMode === "hiragana" ? "direct" : "hiragana");
      case "direct":
        return this.setInputMode("direct");
      case "hiragana":
        return this.setInputMode("hiragana");
      case "nonconvert":
        if (this.mode.kind === "idle") {
          return this.setInputMode("direct");
        }
        return this.commitWithoutConversion();
      case "convert":
        if (this.inputMode === "direct") {
          return this.setInputMode("hiragana");
        }
        if (this.mode.kind === "composing") {
          return this.startConversion(this.mode);
        }
        return this.snapshot(false);
      default: {
        const exhaustive: never = command;
        return exhaustive;
      }
    }
  }

  private async commitWithoutConversion(): Promise<ImeView> {
    if (this.mode.kind === "composing") {
      const reading = flushRomaji(this.mode.romaji).kana;
      this.mode = { kind: "idle" };
      return view(true, "", reading, [], 0, false);
    }
    if (this.mode.kind === "converting") {
      const reading = this.mode.reading;
      this.mode = { kind: "idle" };
      return view(true, "", reading, [], 0, false);
    }
    return this.snapshot(true);
  }

  private async commitPending(): Promise<string | null> {
    if (this.mode.kind === "composing") {
      const committed = await this.commitComposition(this.mode);
      return committed.commit;
    }
    if (this.mode.kind === "converting") {
      const committed = await this.commitConversion(this.mode);
      return committed.commit;
    }
    return null;
  }

  async applyLiveConversion(): Promise<ImeView> {
    if (this.inputMode !== "hiragana" || this.mode.kind !== "composing" || !this.settings.liveConversion) {
      return this.snapshot(false);
    }
    const reading = flushRomaji(this.mode.romaji).kana;
    if ([...reading].length < this.settings.liveMinChars) {
      return this.snapshot(false);
    }
    const conversion = await this.convert(reading);
    const live = conversion.segments.map((segment) => segment.candidates[0]?.value ?? "").join("");
    this.mode = { kind: "composing", romaji: this.mode.romaji, live };
    return this.snapshot(true);
  }

  private async onIdle(input: KeyInput): Promise<ImeView> {
    if (isRomajiKey(input.key)) {
      const romaji = pushRomaji(emptyRomaji(), input.key);
      this.mode = { kind: "composing", romaji, live: null };
      return this.afterComposition();
    }
    return this.snapshot(false);
  }

  private async onComposing(
    input: KeyInput,
    mode: Extract<Mode, { kind: "composing" }>,
  ): Promise<ImeView> {
    if (isRomajiKey(input.key)) {
      const romaji = pushRomaji(mode.romaji, input.key);
      this.mode = { kind: "composing", romaji, live: null };
      return this.afterComposition();
    }
    if (input.key === "Backspace") {
      const current = displayRomaji(mode.romaji);
      if (current.length === 0) {
        this.mode = { kind: "idle" };
        return view(true, "", null, [], 0, false);
      }
      const next = current.slice(0, -1);
      this.mode =
        next.length === 0
          ? { kind: "idle" }
          : { kind: "composing", romaji: { kana: next, pending: "" }, live: null };
      return this.snapshot(true);
    }
    if (input.key === " " || input.key === "Spacebar") {
      return this.startConversion(mode);
    }
    if (input.key === "Enter") {
      return this.commitComposition(mode);
    }
    if (isEscape(input)) {
      this.mode = { kind: "idle" };
      return view(true, "", null, [], 0, false);
    }
    return this.snapshot(false);
  }

  private async onConverting(
    input: KeyInput,
    mode: Extract<Mode, { kind: "converting" }>,
  ): Promise<ImeView> {
    const key = normalizeKey(input);
    if (key === " " || key === "Spacebar" || key === "Tab") {
      const backward = input.shiftKey === true && (key === "Tab" || key === " " || key === "Spacebar");
      return this.moveCandidate(mode, backward ? -1 : 1);
    }
    if (key === "PageDown") {
      return this.moveCandidate(mode, this.settings.candidateWindow.pageSize);
    }
    if (key === "PageUp") {
      return this.moveCandidate(mode, -this.settings.candidateWindow.pageSize);
    }
    if (/^[1-9]$/.test(key)) {
      return this.chooseVisibleCandidate(mode, Number(key) - 1);
    }
    const vertical = this.settings.candidateWindow.vertical;
    if ((vertical && key === "ArrowDown") || (!vertical && key === "ArrowRight")) {
      return this.moveCandidate(mode, 1);
    }
    if ((vertical && key === "ArrowUp") || (!vertical && key === "ArrowLeft")) {
      return this.moveCandidate(mode, -1);
    }
    if ((vertical && key === "ArrowRight") || (!vertical && key === "ArrowDown")) {
      const segment = Math.min(mode.segment + 1, mode.conversion.segments.length - 1);
      this.mode = { ...mode, segment };
      return this.snapshot(true);
    }
    if ((vertical && key === "ArrowLeft") || (!vertical && key === "ArrowUp")) {
      const segment = Math.max(mode.segment - 1, 0);
      this.mode = { ...mode, segment };
      return this.snapshot(true);
    }
    if (input.key === "Enter") {
      return this.commitConversion(mode);
    }
    if (isEscape(input)) {
      this.mode = {
        kind: "composing",
        romaji: { kana: mode.reading, pending: "" },
        live: null,
      };
      return this.snapshot(true);
    }
    if (isRomajiKey(input.key)) {
      const committed = await this.commitConversion(mode);
      const next = await this.onIdle(input);
      return {
        ...next,
        commit: committed.commit,
      };
    }
    return this.snapshot(false);
  }

  private async afterComposition(): Promise<ImeView> {
    if (this.mode.kind !== "composing") {
      return this.snapshot(true);
    }
    const shown = displayRomaji(this.mode.romaji);
    const last = [...shown].at(-1) ?? "";
    if (
      this.settings.punctuationCommit &&
      this.settings.punctuationChars.includes(last) &&
      shown.length > 1
    ) {
      const body = shown.slice(0, -1);
      const reading = flushRomaji({ kana: body, pending: "" }).kana;
      let text = reading + last;
      if (this.settings.liveConversion && [...reading].length >= this.settings.liveMinChars) {
        const conversion = await this.convert(reading);
        text =
          conversion.segments
            .map((segment) => segment.candidates[0]?.value ?? "")
            .join("") + last;
        await this.converter.commit(
          reading,
          conversion.segments.map(() => 0),
        );
      }
      this.mode = { kind: "idle" };
      return view(true, "", text, [], 0, false);
    }
    return this.snapshot(true);
  }

  private async startConversion(mode: Extract<Mode, { kind: "composing" }>): Promise<ImeView> {
    const reading = flushRomaji(mode.romaji).kana;
    const conversion = await this.convert(reading);
    this.mode = {
      kind: "converting",
      reading,
      conversion,
      segment: 0,
      choice: conversion.segments.map(() => 0),
      aiText: null,
    };
    return this.snapshot(true);
  }

  convertingReading(): string | null {
    return this.mode.kind === "converting" ? this.mode.reading : null;
  }

  applyAiCandidate(reading: string, text: string): ImeView | null {
    if (this.mode.kind !== "converting" || this.mode.reading !== reading || this.mode.aiText !== null) {
      return null;
    }
    const cleaned = text.trim();
    const mozcFirst = this.mode.conversion.segments
      .map((segment) => segment.candidates[0]?.value ?? "")
      .join("");
    if (cleaned.length === 0 || cleaned === mozcFirst) {
      return null;
    }
    const choice = [...this.mode.choice];
    if (this.mode.segment === 0 && (choice[0] ?? 0) === 0) {
      choice[0] = 0;
    } else if (this.mode.segment === 0) {
      choice[0] = (choice[0] ?? 0) + 1;
    }
    this.mode = { ...this.mode, aiText: cleaned, choice };
    return this.snapshot(true);
  }

  private async commitComposition(mode: Extract<Mode, { kind: "composing" }>): Promise<ImeView> {
    const reading = flushRomaji(mode.romaji).kana;
    const text = mode.live ?? reading;
    if (mode.live) {
      const conversion = await this.convert(reading);
      await this.converter.commit(
        reading,
        conversion.segments.map(() => 0),
      );
    }
    this.mode = { kind: "idle" };
    return view(true, "", text, [], 0, false);
  }

  private async commitConversion(mode: Extract<Mode, { kind: "converting" }>): Promise<ImeView> {
    const aiSelected = mode.aiText !== null && mode.segment === 0 && (mode.choice[0] ?? 0) === 0;
    const text = aiSelected
      ? mode.aiText ?? ""
      : mode.conversion.segments
          .map((segment, index) => {
            const choice = mode.choice[index] ?? 0;
            const adjusted = mode.aiText !== null && index === 0 ? Math.max(0, choice - 1) : choice;
            return segment.candidates[adjusted]?.value ?? "";
          })
          .join("");
    if (!aiSelected) {
      const choices = mode.conversion.segments.map((_, index) => {
        const choice = mode.choice[index] ?? 0;
        return mode.aiText !== null && index === 0 ? Math.max(0, choice - 1) : choice;
      });
      await this.converter.commit(mode.reading, choices);
    }
    this.mode = { kind: "idle" };
    return view(true, "", text, [], 0, false);
  }

  private async convert(reading: string): Promise<Conversion> {
    const conversion = await this.converter.convert(reading);
    return this.correction.correct(reading, conversion);
  }

  private shouldSwallowKeyUp(input: KeyInput): boolean {
    if (modeCommand(input.key, input.code, input.keyCode, this.inputMode === "direct")) {
      return true;
    }
    if (this.mode.kind !== "converting") {
      return false;
    }
    const key = normalizeKey(input);
    return (
      key === " " ||
      key === "Spacebar" ||
      key === "Tab" ||
      key === "PageDown" ||
      key === "PageUp" ||
      key === "ArrowDown" ||
      key === "ArrowUp" ||
      key === "ArrowLeft" ||
      key === "ArrowRight" ||
      key === "Enter" ||
      key === "Escape" ||
      key === "Esc" ||
      /^[1-9]$/.test(key)
    );
  }

  private candidateCount(mode: Extract<Mode, { kind: "converting" }>): number {
    const size = mode.conversion.segments[mode.segment]?.candidates.length ?? 0;
    return mode.aiText !== null && mode.segment === 0 ? size + 1 : size;
  }

  private compositionText(mode: Extract<Mode, { kind: "converting" }>): string {
    if (mode.aiText !== null && mode.segment === 0 && (mode.choice[0] ?? 0) === 0) {
      return mode.aiText;
    }
    return mode.conversion.segments
      .map((segment, index) => {
        const choice = mode.choice[index] ?? 0;
        const adjusted = mode.aiText !== null && index === 0 ? Math.max(0, choice - 1) : choice;
        return segment.candidates[adjusted]?.value ?? "";
      })
      .join("");
  }

  private moveCandidate(
    mode: Extract<Mode, { kind: "converting" }>,
    delta: number,
  ): ImeView {
    const choice = [...mode.choice];
    const size = this.candidateCount(mode);
    const current = choice[mode.segment] ?? 0;
    choice[mode.segment] = (current + delta + size * 8) % size;
    this.mode = { ...mode, choice };
    return this.snapshot(true);
  }

  private async chooseVisibleCandidate(
    mode: Extract<Mode, { kind: "converting" }>,
    offset: number,
  ): Promise<ImeView> {
    const pageSize = this.settings.candidateWindow.pageSize;
    const current = mode.choice[mode.segment] ?? 0;
    const pageStart = Math.floor(current / pageSize) * pageSize;
    const index = pageStart + offset;
    const size = this.candidateCount(mode);
    if (index >= size) {
      return this.snapshot(true);
    }
    const choice = [...mode.choice];
    choice[mode.segment] = index;
    this.mode = { ...mode, choice };
    return this.commitConversion(this.mode);
  }

  private snapshot(handled: boolean): ImeView {
    switch (this.mode.kind) {
      case "idle":
        return view(handled, "", null, [], 0, false);
      case "composing": {
        const composition = this.mode.live ?? displayRomaji(this.mode.romaji);
        return view(handled, composition, null, [], 0, false);
      }
      case "converting": {
        const segmentCandidates =
          this.mode.conversion.segments[this.mode.segment]?.candidates.map(
            (candidate) => candidate.value,
          ) ?? [];
        const showAi = this.mode.aiText !== null && this.mode.segment === 0;
        const candidates = showAi ? [this.mode.aiText ?? "", ...segmentCandidates] : segmentCandidates;
        const notes = candidates.map((_, index) => (showAi && index === 0 ? "AI" : ""));
        return view(
          handled,
          this.compositionText(this.mode),
          null,
          candidates,
          this.mode.choice[this.mode.segment] ?? 0,
          true,
          notes,
        );
      }
      default: {
        const exhaustive: never = this.mode;
        return exhaustive;
      }
    }
  }
}

function isRomajiKey(key: string): boolean {
  return key.length === 1 && /[a-zA-Z,\.\-\[\]]/.test(key);
}

function isEscape(input: KeyInput): boolean {
  return input.key === "Escape" || input.key === "Esc" || input.code === "Escape";
}

function normalizeKey(input: KeyInput): string {
  if (input.key === "Esc" || input.key === "Escape" || input.code === "Escape") {
    return "Escape";
  }
  if (input.key === "Down" || input.code === "ArrowDown") {
    return "ArrowDown";
  }
  if (input.key === "Up" || input.code === "ArrowUp") {
    return "ArrowUp";
  }
  if (input.key === "Left" || input.code === "ArrowLeft") {
    return "ArrowLeft";
  }
  if (input.key === "Right" || input.code === "ArrowRight") {
    return "ArrowRight";
  }
  if (input.code === "Space") {
    return " ";
  }
  if (input.code === "Tab") {
    return "Tab";
  }
  if (input.code === "PageDown" || input.code === "PageUp") {
    return input.code;
  }
  if (input.code && /^Digit[1-9]$/.test(input.code)) {
    return input.code.slice(5);
  }
  if (input.code && /^Numpad[1-9]$/.test(input.code)) {
    return input.code.slice(6);
  }
  return input.key;
}

function view(
  handled: boolean,
  composition: string,
  commit: string | null,
  candidates: readonly string[],
  candidateIndex: number,
  showCandidates: boolean,
  candidateNotes: readonly string[] = [],
): ImeView {
  return { handled, composition, commit, candidates, candidateIndex, showCandidates, candidateNotes };
}
