export type Candidate = {
  readonly value: string;
};

export type Segment = {
  readonly reading: string;
  readonly candidates: readonly Candidate[];
};

export type Conversion = {
  readonly segments: readonly Segment[];
};

export type Converter = {
  convert(reading: string): Conversion;
  commit(reading: string, choices: readonly number[]): void;
  replaceUserDictionary(entries: readonly UserDictionaryEntry[]): void;
  exportProfile(): ProfileSnapshot;
  importProfile(snapshot: ProfileSnapshot): void;
};

export type UserDictionaryEntry = {
  readonly reading: string;
  readonly word: string;
};

export type ProfileSnapshot = {
  readonly files: Readonly<Record<string, string>>;
};

export type CorrectionStage = {
  correct(reading: string, conversion: Conversion): Conversion;
};

export const identityCorrection: CorrectionStage = {
  correct(_reading, conversion) {
    return conversion;
  },
};
