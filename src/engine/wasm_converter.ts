import type {
  Conversion,
  Converter,
  ProfileSnapshot,
  UserDictionaryEntry,
} from "./types.ts";

export type MozkeyModule = {
  HEAPU8: Uint8Array;
  FS: {
    readFile(path: string): Uint8Array;
    writeFile(path: string, data: Uint8Array): void;
    analyzePath(path: string): { exists: boolean };
  };
  _malloc(size: number): number;
  _free(ptr: number): void;
  _mozkey_init(ptr: number, size: number): number;
  _mozkey_convert(ptr: number): number;
  _mozkey_commit(reading: number, choices: number): number;
  _mozkey_user_dict_replace(ptr: number): number;
  _mozkey_reload(): number;
  UTF8ToString(ptr: number): string;
};

type CreateModule = (options?: {
  locateFile?: (path: string) => string;
  wasmBinary?: ArrayBuffer;
}) => Promise<MozkeyModule>;

const PROFILE_FILES = [
  "segment.db",
  "boundary.db",
  "cform.db",
  ".history.db",
  "user_dictionary.db",
  ".encrypt_key.db",
] as const;

export async function loadWasmConverter(options: {
  readonly createModule: CreateModule;
  readonly wasmBinary: ArrayBuffer;
  readonly dictionary: Uint8Array;
  readonly profile?: ProfileSnapshot;
}): Promise<Converter> {
  const module = await options.createModule({
    wasmBinary: options.wasmBinary,
  });
  const dictPtr = module._malloc(options.dictionary.byteLength);
  module.HEAPU8.set(options.dictionary, dictPtr);
  const ok = module._mozkey_init(dictPtr, options.dictionary.byteLength);
  module._free(dictPtr);
  if (!ok) {
    throw new Error("mozkey engine initialization failed");
  }
  const converter = new WasmConverter(module, options.dictionary);
  if (options.profile) {
    converter.importProfile(options.profile);
  }
  return converter;
}

class WasmConverter implements Converter {
  private readonly module: MozkeyModule;
  private readonly dictionary: Uint8Array;

  constructor(module: MozkeyModule, dictionary: Uint8Array) {
    this.module = module;
    this.dictionary = dictionary;
  }

  convert(reading: string): Conversion {
    const ptr = this.alloc(reading);
    const json = this.module.UTF8ToString(this.module._mozkey_convert(ptr));
    this.module._free(ptr);
    return parseConversion(json);
  }

  commit(reading: string, choices: readonly number[]): void {
    const readingPtr = this.alloc(reading);
    const choicesPtr = this.alloc(choices.join(","));
    const ok = this.module._mozkey_commit(readingPtr, choicesPtr);
    this.module._free(readingPtr);
    this.module._free(choicesPtr);
    if (!ok) {
      throw new Error("mozkey commit failed");
    }
  }

  replaceUserDictionary(entries: readonly UserDictionaryEntry[]): void {
    const text = entries.map((entry) => `${entry.reading}\t${entry.word}`).join("\n") + "\n";
    const ptr = this.alloc(text);
    const ok = this.module._mozkey_user_dict_replace(ptr);
    this.module._free(ptr);
    if (!ok) {
      throw new Error("user dictionary update failed");
    }
  }

  exportProfile(): ProfileSnapshot {
    const files: Record<string, string> = {};
    for (const name of PROFILE_FILES) {
      const path = `/tmp/${name}`;
      if (!this.module.FS.analyzePath(path).exists) {
        continue;
      }
      files[name] = bytesToBase64(this.module.FS.readFile(path));
    }
    return { files };
  }

  importProfile(snapshot: ProfileSnapshot): void {
    for (const [name, encoded] of Object.entries(snapshot.files)) {
      if (!PROFILE_FILES.includes(name as (typeof PROFILE_FILES)[number])) {
        continue;
      }
      this.module.FS.writeFile(`/tmp/${name}`, base64ToBytes(encoded));
    }
    this.reinitialize();
  }

  private reinitialize(): void {
    const dictPtr = this.module._malloc(this.dictionary.byteLength);
    this.module.HEAPU8.set(this.dictionary, dictPtr);
    const ok = this.module._mozkey_init(dictPtr, this.dictionary.byteLength);
    this.module._free(dictPtr);
    if (!ok) {
      throw new Error("mozkey engine initialization failed");
    }
  }

  private alloc(text: string): number {
    const bytes = new TextEncoder().encode(`${text}\0`);
    const ptr = this.module._malloc(bytes.byteLength);
    this.module.HEAPU8.set(bytes, ptr);
    return ptr;
  }
}

function parseConversion(json: string): Conversion {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== "object" || parsed === null || !("segments" in parsed)) {
    throw new Error("invalid conversion payload");
  }
  const segments = (parsed as { segments: unknown }).segments;
  if (!Array.isArray(segments)) {
    throw new Error("invalid conversion segments");
  }
  return {
    segments: segments.map((segment) => {
      if (typeof segment !== "object" || segment === null) {
        throw new Error("invalid segment");
      }
      const record = segment as { reading?: unknown; candidates?: unknown };
      if (typeof record.reading !== "string" || !Array.isArray(record.candidates)) {
        throw new Error("invalid segment fields");
      }
      return {
        reading: record.reading,
        candidates: record.candidates.map((value) => {
          if (typeof value !== "string") {
            throw new Error("invalid candidate");
          }
          return { value };
        }),
      };
    }),
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
