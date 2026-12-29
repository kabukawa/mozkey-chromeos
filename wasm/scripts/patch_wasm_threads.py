#!/usr/bin/env python3
import sys
from pathlib import Path

src = Path(sys.argv[1])

replacements = [
    (
        src / "dictionary" / "external_dictionary_manager.cc",
        "  if (start_worker) worker_ = std::thread([this] { WorkerLoop(); });",
        "#if !defined(__wasm__)\n"
        "  if (start_worker) worker_ = std::thread([this] { WorkerLoop(); });\n"
        "#else\n"
        "  (void)start_worker;\n"
        "#endif",
    ),
    (
        src / "converter" / "lexicon_watcher.cc",
        "  if (!worker_.joinable() && !sources_.empty()) {\n"
        "    worker_ = std::thread(&LexiconWatcher::Run, this);\n"
        "  }",
        "#if !defined(__wasm__)\n"
        "  if (!worker_.joinable() && !sources_.empty()) {\n"
        "    worker_ = std::thread(&LexiconWatcher::Run, this);\n"
        "  }\n"
        "#endif",
    ),
]

for path, old, new in replacements:
    text = path.read_text(encoding="utf-8")
    if new in text:
        continue
    if old not in text:
        raise SystemExit(f"pattern not found in {path}")
    path.write_text(text.replace(old, new, 1), encoding="utf-8")
