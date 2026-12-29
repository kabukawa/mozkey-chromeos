#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MOZKEY_COMMIT="a8b3c1b8f8da2aa7df9506ff98515e49453e33fe"
MOZKEY_DIR="${MOZKEY_DIR:-$ROOT/third_party/mozkey}"
SRC_DIR="$MOZKEY_DIR/src"
BUILD_DIR="$ROOT/wasm/.build"
DIST_DIR="$ROOT/wasm/dist"

if ! command -v em++ >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  source "${EMSDK_HOME:-$HOME/emsdk}/emsdk_env.sh"
fi

for cmd in git bazel ninja python3 em++ emcc; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "missing tool: $cmd" >&2
    exit 1
  fi
done

if [ ! -d "$MOZKEY_DIR/.git" ]; then
  mkdir -p "$(dirname "$MOZKEY_DIR")"
  git clone https://github.com/koyasi777/mozkey.git "$MOZKEY_DIR"
fi

CURRENT="$(git -C "$MOZKEY_DIR" rev-parse HEAD)"
if [ "$CURRENT" != "$MOZKEY_COMMIT" ]; then
  git -C "$MOZKEY_DIR" fetch --depth 1 origin "$MOZKEY_COMMIT"
  git -C "$MOZKEY_DIR" checkout --force FETCH_HEAD
fi

cp "$ROOT/wasm/shim/base/thread.h" "$SRC_DIR/base/thread.h"
python3 "$ROOT/wasm/scripts/patch_wasm_threads.py" "$SRC_DIR"

PROFILE_DIR="$SRC_DIR/data/dictionary_koyasi/generated/profiled"
mkdir -p "$PROFILE_DIR"
cp "$SRC_DIR/data/dictionary_koyasi/sample/mozcdic-ut-sample.txt" \
  "$PROFILE_DIR/mozcdic-ut-daily.txt"
: > "$PROFILE_DIR/mozcdic-ut-personal-names-daily.txt"
: > "$PROFILE_DIR/koyasi-syntax-guard.txt"

export USE_BAZEL_VERSION=9.0.2
BAZEL_FLAGS=(--config=oss_linux --config=release_build)

(
  cd "$SRC_DIR"
  bazel build "${BAZEL_FLAGS[@]}" \
    //data_manager/oss:mozc_dataset_for_oss \
    //engine:engine \
    //engine:engine_converter \
    //composer:composer \
    //data_manager:data_manager
)

EXECROOT="$(cd "$SRC_DIR" && bazel info execution_root)"
mkdir -p "$BUILD_DIR" "$DIST_DIR"
AQUERY="$BUILD_DIR/aquery.json"
(
  cd "$SRC_DIR"
  bazel aquery "${BAZEL_FLAGS[@]}" --output=jsonproto --include_artifacts=false \
    'mnemonic("CppCompile", deps(//engine:engine + //engine:engine_converter + //composer:composer + //data_manager:data_manager))' \
    > "$AQUERY"
)

python3 "$ROOT/wasm/scripts/gen_ninja.py" \
  --aquery "$AQUERY" \
  --execroot "$EXECROOT" \
  --shim-dir "$ROOT/wasm/shim" \
  --wrapper "$ROOT/wasm/cpp/mozkey_wasm.cc" \
  --build-dir "$BUILD_DIR" \
  --dist-dir "$DIST_DIR"

(
  cd "$EXECROOT"
  ninja -f "$BUILD_DIR/build.ninja"
)
cp -f "$SRC_DIR/bazel-bin/data_manager/oss/mozc.data" "$DIST_DIR/mozc.data"
chmod 0644 "$DIST_DIR/mozkey_core.js" "$DIST_DIR/mozkey_core.wasm" "$DIST_DIR/mozc.data"
ls -lh "$DIST_DIR/mozkey_core.js" "$DIST_DIR/mozkey_core.wasm" "$DIST_DIR/mozc.data"
