import { mkdtempSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const chrome = process.env.CHROME ?? "/usr/local/bin/chrome";
const port = 9224;
const profile = mkdtempSync(join(tmpdir(), "mozkey-ai-"));
const unpacked = mkdtempSync(join(tmpdir(), "mozkey-ai-unpacked-"));
cpSync(dist, unpacked, { recursive: true });

const child = spawn(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    "about:blank",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);

try {
  const version = await waitForVersion();
  const browser = await openSocket(version.webSocketDebuggerUrl);
  const loaded = await send(browser, "Extensions.loadUnpacked", { path: unpacked });
  const extensionId = loaded.id;
  await delay(800);
  const worker = await waitForTarget(extensionId, "service_worker");
  const page = await openSocket(worker.webSocketDebuggerUrl);
  const measured = await send(page, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      await chrome.runtime.sendMessage({ mozkey: "engine", op: "ready" });
      const started = performance.now();
      const loaded = await chrome.runtime.sendMessage({ mozkey: "ai", op: "load" });
      const loadMs = Math.round(performance.now() - started);
      const samples = [];
      let text = "";
      for (let i = 0; i < 3; i++) {
        const result = await chrome.runtime.sendMessage({
          mozkey: "ai",
          op: "convert",
          reading: "わたしはにほんごをはなす",
        });
        if (result?.error) return { error: result.error, loaded };
        text = result?.text ?? "";
        samples.push(result?.ms ?? -1);
      }
      const stats = await chrome.runtime.sendMessage({ mozkey: "ai", op: "stats" });
      return { loadMs: stats?.loadMs ?? loadMs, text, samples, stats, loaded };
    })()`,
  });
  page.close();
  browser.close();
  const value = measured.result?.value;
  console.log(JSON.stringify(value));
  if (!value || value.error) {
    throw new Error(`AI check failed: ${JSON.stringify(value)}`);
  }
  if (value.text !== "私は日本語を話す") {
    throw new Error(`AI text was ${JSON.stringify(value.text)}`);
  }
  const slow = (value.samples ?? []).some((sample) => sample > 2000);
  if (slow) {
    throw new Error(`AI correction exceeded 2000 ms: ${JSON.stringify(value.samples)}`);
  }
} finally {
  child.kill("SIGTERM");
  await delay(400);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(unpacked, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function waitForVersion() {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return response.json();
    } catch {}
    await delay(250);
  }
  throw new Error("chrome did not start");
}

async function waitForTarget(extensionId, type) {
  for (let i = 0; i < 40; i++) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
    const match = targets.find((target) => target.type === type && String(target.url).includes(extensionId));
    if (match) return match;
    await delay(250);
  }
  throw new Error(`missing ${type}`);
}

function openSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.addEventListener("open", () => resolve(socket));
    socket.addEventListener("error", reject);
  });
}

function send(socket, method, params = {}) {
  const id = Math.floor(Math.random() * 1e9);
  return new Promise((resolve, reject) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      socket.removeEventListener("message", onMessage);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    };
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
