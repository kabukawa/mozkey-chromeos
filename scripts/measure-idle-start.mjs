import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const profile = mkdtempSync(join(tmpdir(), "mozkey-idle-"));
const port = 9350;
const chrome = process.env.CHROME ?? "/usr/local/bin/chrome";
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
  const loaded = await send(browser, "Extensions.loadUnpacked", { path: dist });
  const extensionId = loaded.id;
  await delay(800);
  const created = await send(browser, "Target.createTarget", {
    url: `chrome-extension://${extensionId}/extension/options.html`,
  });
  await delay(400);
  const options = (await listTargets()).find((target) => target.id === created.targetId);
  const optionsPage = await openSocket(options.webSocketDebuggerUrl);
  await waitForEngine(extensionId);

  const samples = [];
  for (let i = 0; i < 5; i++) {
    const worker = (await listTargets()).find(
      (target) => target.type === "service_worker" && target.url.includes(extensionId),
    );
    if (worker) {
      await send(browser, "Target.closeTarget", { targetId: worker.id });
    }
    await delay(200);
    const engineBefore = await engineState(extensionId);
    const started = Date.now();
    await send(optionsPage, "Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: "chrome.runtime.sendMessage({ wake: true }).then(() => 1, () => 0)",
    });
    const woken = await waitForWorker(extensionId);
    const workerPage = await openSocket(woken.webSocketDebuggerUrl);
    const converted = await send(workerPage, "Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const start = performance.now();
        const result = await chrome.runtime.sendMessage({
          mozkey: "engine",
          op: "convert",
          reading: "わたしはにほんごをはなす",
        });
        const text = (result?.segments ?? [])
          .map((segment) => segment.candidates?.[0]?.value ?? "")
          .join("");
        return { ms: performance.now() - start, text };
      })()`,
    });
    const value = converted.result?.value;
    samples.push({
      wallMs: Date.now() - started,
      convertMs: value?.ms ?? null,
      text: value?.text ?? "",
      engineReadyBeforeWake: engineBefore.ready,
      engineError: engineBefore.error,
    });
    workerPage.close();
  }
  console.log(JSON.stringify(samples));
  optionsPage.close();
  browser.close();
} finally {
  child.kill("SIGTERM");
  await delay(400);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function engineState(extensionId) {
  const engine = (await listTargets()).find(
    (target) => target.url.includes(extensionId) && target.url.includes("offscreen.html"),
  );
  if (!engine) {
    return { ready: false, error: "missing" };
  }
  const page = await openSocket(engine.webSocketDebuggerUrl);
  const result = await send(page, "Runtime.evaluate", {
    returnByValue: true,
    expression: "({ ready: !!globalThis.mozkeyEngineReady, error: globalThis.mozkeyEngineError || null })",
  });
  page.close();
  return result.result?.value ?? { ready: false, error: "unreadable" };
}

async function waitForEngine(extensionId) {
  for (let i = 0; i < 50; i++) {
    const state = await engineState(extensionId).catch(() => ({ ready: false }));
    if (state.ready) {
      return;
    }
    await delay(100);
  }
  throw new Error("engine did not become ready");
}

async function waitForWorker(extensionId) {
  for (let i = 0; i < 50; i++) {
    const worker = (await listTargets()).find(
      (target) => target.type === "service_worker" && target.url.includes(extensionId),
    );
    if (worker) {
      return worker;
    }
    await delay(20);
  }
  throw new Error("service worker did not restart");
}

async function listTargets() {
  return fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
}

async function waitForVersion() {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) {
        return response.json();
      }
    } catch {
      // Chrome is still starting.
    }
    await delay(250);
  }
  throw new Error("chrome debugger did not start");
}

function openSocket(url) {
  const socket = new WebSocket(url);
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve(socket));
    socket.addEventListener("error", reject);
  });
}

function send(socket, method, params) {
  const id = Math.floor(Math.random() * 1_000_000);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${method} timeout`)), 30000);
    const onMessage = (event) => {
      const message = JSON.parse(event.data.toString());
      if (message.id !== id) {
        return;
      }
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      if (message.error) {
        reject(new Error(JSON.stringify(message.error)));
        return;
      }
      if (message.result?.exceptionDetails) {
        reject(new Error(JSON.stringify(message.result.exceptionDetails)));
        return;
      }
      resolve(message.result ?? message);
    };
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
