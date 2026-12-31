import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const wasm = join(root, "wasm", "dist");

for (const name of ["mozkey_core.js", "mozkey_core.wasm", "mozc.data"]) {
  if (!existsSync(join(wasm, name))) {
    console.error(`missing ${name}; run wasm/scripts/build.sh first`);
    process.exit(1);
  }
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const tsc = spawnSync(
  "npx",
  ["tsc", "-p", "tsconfig.build.json"],
  { cwd: root, stdio: "inherit" },
);
if (tsc.status !== 0) {
  process.exit(tsc.status ?? 1);
}

cpSync(join(root, "src", "extension", "manifest.json"), join(dist, "manifest.json"));
cpSync(join(root, "src", "extension", "options.html"), join(dist, "extension", "options.html"));
cpSync(join(root, "src", "extension", "options.css"), join(dist, "extension", "options.css"));
cpSync(join(root, "src", "extension", "offscreen.html"), join(dist, "extension", "offscreen.html"));
mkdirSync(join(dist, "wasm"), { recursive: true });
for (const name of ["mozkey_core.js", "mozkey_core.wasm", "mozc.data"]) {
  cpSync(join(wasm, name), join(dist, "wasm", name));
}
const model = join(root, "third_party", "nagamochi-Q5_K_M.gguf");
if (!existsSync(model)) {
  console.error("missing nagamochi model; run node scripts/fetch-nagamochi.mjs first");
  process.exit(1);
}
for (const name of ["nagamochi.js", "nagamochi.wasm"]) {
  if (!existsSync(join(wasm, name))) {
    console.error(`missing ${name}; run wasm/scripts/build-nagamochi.sh first`);
    process.exit(1);
  }
}
mkdirSync(join(dist, "ai"), { recursive: true });
cpSync(model, join(dist, "ai", "nagamochi-Q5_K_M.gguf"));
cpSync(join(wasm, "nagamochi.js"), join(dist, "ai", "nagamochi.js"));
cpSync(join(wasm, "nagamochi.wasm"), join(dist, "ai", "nagamochi.wasm"));
cpSync(join(root, "LICENSE"), join(dist, "LICENSE"));
cpSync(join(root, "THIRD_PARTY_NOTICES.md"), join(dist, "THIRD_PARTY_NOTICES.md"));
console.log("built", dist);
