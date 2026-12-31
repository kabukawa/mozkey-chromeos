import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "third_party", "nagamochi-Q5_K_M.gguf");
const expected = "bac5d6a0e9dd3a110c51b242eb9239f278e1bf8a5747a8611de8b0af9743c05c";
const url =
  "https://huggingface.co/Miwa-Keita/nagamochi-v1-stage2-gguf/resolve/f8c94fb3efe4915b21dddf8bdeafd3a27682d8d4/model-Q5_K_M.gguf";

if (existsSync(target) && sha256(readFileSync(target)) === expected) {
  console.log("nagamochi model already verified");
  process.exit(0);
}

const response = await fetch(url);
if (!response.ok) {
  throw new Error(`nagamochi download failed: ${response.status}`);
}
const bytes = Buffer.from(await response.arrayBuffer());
const digest = sha256(bytes);
if (digest !== expected) {
  throw new Error(`nagamochi sha256 mismatch: ${digest}`);
}
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, bytes);
console.log("nagamochi model verified", bytes.length);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
