# Architecture

## Goal

Ship a Manifest V3 Chrome extension that types Japanese on ChromeOS Flex through `chrome.input.ime`, with mozkey's converter and dictionary compiled to WebAssembly and running offline inside the extension.

## Two shapes

Shape A keeps the converter in WASM and the input session in TypeScript.

- WASM owns dictionary load, kana-to-kanji conversion, candidate lists, commit learning, and the user dictionary file.
- TypeScript owns romaji composition, the IME state machine, delayed live conversion, punctuation commit, settings, and the `chrome.input.ime` adapter.
- The correction stage is a TypeScript interface with an identity implementation. A later Zenz stage can replace it without changing the converter boundary.

Shape B compiles mozkey's session layer into WASM and leaves TypeScript as a thin `chrome.input.ime` adapter.

- Session, keymap, live conversion, and punctuation stay in C++.
- The WASM module grows to include session, config, and IPC-facing code that this extension does not use.
- `chrome.input.ime` still needs a TypeScript adapter, so the session would exist twice in spirit: once in C++ and once at the Chrome boundary.

Shape A is the one implemented. Each piece of state has one owner. Callers of the converter only pass a reading and receive segments. Live conversion and punctuation are session policy, not converter policy, which matches where mozkey implements them.

## WASM boundary

The exported C ABI is:

- `mozkey_init(data, size)` loads `mozc.data` bytes and creates the engine.
- `mozkey_convert(reading)` returns JSON segments and candidates.
- `mozkey_commit(reading, choices)` commits the chosen candidate indexes and writes learning history.
- `mozkey_export_profile()` and `mozkey_import_profile(json)` persist history files.
- `mozkey_user_dict_replace(json)` rewrites the user dictionary and reloads the engine.

The module is a single-thread Emscripten build. mozkey's `base/thread.h` refuses WASM without pthreads, and extension service workers cannot rely on `SharedArrayBuffer`. The build substitutes a thread header that runs the task on the calling thread. Conversion itself does not need a background thread.

`mozc.data` stays a separate file. Embedding the dictionary in the WASM binary would inflate startup and the script size.

## Modules

- `wasm/`: C ABI, Emscripten build, generated `mozkey_core.js`, `mozkey_core.wasm`, `mozc.data`.
- `src/engine/`: `Converter` interface, WASM loader, identity correction stage.
- `src/session/`: romaji composer and IME state machine.
- `src/extension/`: manifest, service worker, options page.
- `tests/`: Node tests against the real WASM module, plus a mocked `chrome.input.ime`.

## Dictionary

The host Bazel build produces `mozc.data` from mozkey's OSS dictionary, manual overrides, and the checked-in koyasi sample dictionary. The desktop `daily` profile is generated from external dictionaries that are not in git, so this extension does not redistribute that profile.

## Upstream pin

mozkey commit `a8b3c1b8f8da2aa7df9506ff98515e49453e33fe`.
