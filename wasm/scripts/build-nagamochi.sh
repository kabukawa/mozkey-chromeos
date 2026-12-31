#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LLAMA_COMMIT="43f93ee8f1614e5d9b8af3ffa3be8af5c21d8100"
SRC="$ROOT/third_party/llama.cpp"
BUILD="$ROOT/wasm/.build-nagamochi"
OUT="$ROOT/wasm/dist"

if ! command -v em++ >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  source "${EMSDK_HOME:-$HOME/emsdk}/emsdk_env.sh"
fi

if [ ! -d "$SRC/.git" ]; then
  git clone https://github.com/ggml-org/llama.cpp.git "$SRC"
fi
git -C "$SRC" fetch --depth 1 origin "$LLAMA_COMMIT"
git -C "$SRC" checkout --detach "$LLAMA_COMMIT"

emcmake cmake -S "$SRC" -B "$BUILD" \
  -DCMAKE_BUILD_TYPE=Release \
  -DGGML_OPENMP=OFF \
  -DLLAMA_OPENSSL=OFF \
  -DLLAMA_BUILD_SERVER=OFF \
  -DLLAMA_BUILD_TESTS=OFF \
  -DGGML_NATIVE=OFF \
  -DLLAMA_WASM_MEM64=OFF
cmake --build "$BUILD" -j"$(nproc)" --target llama

em++ -O2 \
  -sALLOW_MEMORY_GROWTH=1 \
  -sMODULARIZE=1 \
  -sEXPORT_ES6=1 \
  -sEXPORT_NAME=createNagamochi \
  -sEXPORTED_RUNTIME_METHODS=FS,UTF8ToString,stringToUTF8,lengthBytesUTF8 \
  -sEXPORTED_FUNCTIONS=_nagamochi_load,_nagamochi_convert,_malloc,_free \
  -sENVIRONMENT=web \
  -I"$SRC/include" \
  -I"$SRC/ggml/include" \
  "$ROOT/wasm/nagamochi/browser.cpp" \
  "$BUILD/src/libllama.a" \
  "$BUILD/ggml/src/libggml.a" \
  "$BUILD/ggml/src/libggml-cpu.a" \
  "$BUILD/ggml/src/libggml-base.a" \
  -o "$OUT/nagamochi.js"

echo "built nagamochi wasm"
