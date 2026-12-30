import { mkdtempSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const chrome = process.env.CHROME ?? "/usr/local/bin/chrome";
const port = 9223;
const profile = mkdtempSync(join(tmpdir(), "mozkey-offscreen-"));
const unpacked = mkdtempSync(join(tmpdir(), "mozkey-unpacked-"));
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

let stderr = "";
child.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

try {
  const version = await waitForVersion();
  const browser = await openSocket(version.webSocketDebuggerUrl);

  const fresh = await loadAndCheck(browser, unpacked, "fresh load");
  report("a", fresh);

  rmSync(unpacked, { recursive: true, force: true });
  cpSync(dist, unpacked, { recursive: true });
  const reloaded = await loadAndCheck(browser, unpacked, "overwrite reload", fresh.id);
  report("b", reloaded);

  const restarted = await restartWorker(browser, fresh.id);
  report("c", restarted);

  const concurrent = await concurrentStart(browser, fresh.id);
  report("d", concurrent);

  browser.close();
} finally {
  child.kill("SIGTERM");
  await delay(400);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(unpacked, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

function report(name, result) {
  if (result.errors.length > 0 || !result.ready || result.text !== "私は日本語を話す") {
    throw new Error(`${name} failed: ${JSON.stringify(result)}`);
  }
  console.log(name, "ok", result.text);
}

async function loadAndCheck(browser, path, label, expectedId) {
  const loaded = await send(browser, "Extensions.loadUnpacked", { path });
  const id = loaded.id;
  if (typeof id !== "string") {
    throw new Error(`${label} load failed: ${JSON.stringify(loaded)}`);
  }
  if (expectedId && id !== expectedId) {
    throw new Error(`${label} changed extension id`);
  }
  const watched = await watchWorker(id);
  await delay(1500);
  const checked = await engineCheck(browser, id, watched.errors);
  watched.sw.close();
  return { id, ...checked };
}

async function restartWorker(browser, extensionId) {
  const worker = (await listTargets()).find(
    (target) => target.type === "service_worker" && target.url.includes(extensionId),
  );
  if (worker) {
    await send(browser, "Target.closeTarget", { targetId: worker.id });
  }
  await delay(300);
  const options = await send(browser, "Target.createTarget", {
    url: `chrome-extension://${extensionId}/extension/options.html`,
  });
  await delay(400);
  const pageTarget = (await listTargets()).find((target) => target.id === options.targetId);
  const page = await openSocket(pageTarget.webSocketDebuggerUrl);
  await send(page, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: "chrome.runtime.sendMessage({ wake: true }).then(() => 1, () => 0)",
  });
  page.close();
  const watched = await watchWorker(extensionId);
  await delay(800);
  const checked = await engineCheck(browser, extensionId, watched.errors);
  watched.sw.close();
  return checked;
}

async function concurrentStart(browser, extensionId) {
  const watched = await watchWorker(extensionId);
  const result = await send(watched.sw, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const starts = [
        chrome.runtime.sendMessage({ wake: true }).catch(() => undefined),
        chrome.runtime.sendMessage({ mozkey: "engine", op: "ready" }),
        chrome.runtime.sendMessage({ mozkey: "engine", op: "convert", reading: "わたしはにほんごをはなす" }),
        chrome.runtime.sendMessage({ mozkey: "engine", op: "ready" }),
      ];
      const settled = await Promise.allSettled(starts);
      return settled.map((item) => item.status);
    })()`,
  });
  await delay(1500);
  const checked = await engineCheck(browser, extensionId, watched.errors);
  watched.sw.close();
  if (result.result?.value?.some((status) => status !== "fulfilled")) {
    throw new Error(`concurrent start rejected: ${JSON.stringify(result.result?.value)}`);
  }
  return checked;
}

async function engineCheck(browser, extensionId, errors) {
  const engine = await waitForEngine(extensionId);
  const page = await openSocket(engine.webSocketDebuggerUrl);
  let ready;
  try {
    ready = await send(page, "Runtime.evaluate", {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        for (let i = 0; i < 50; i++) {
          if (globalThis.mozkeyEngineReady) return true;
          if (globalThis.mozkeyEngineError) return globalThis.mozkeyEngineError;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return false;
      })()`,
    });
  } catch (error) {
    page.close();
    if (!String(error).includes("Execution context was destroyed")) {
      throw error;
    }
    await delay(250);
    return engineCheck(browser, extensionId, errors);
  }
  page.close();
  const worker = await waitForWorker(extensionId);
  const sw = await openSocket(worker.webSocketDebuggerUrl);
  const converted = await send(sw, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const result = await chrome.runtime.sendMessage({
        mozkey: "engine",
        op: "convert",
        reading: "わたしはにほんごをはなす",
      });
      return (result?.segments ?? []).map((segment) => segment.candidates?.[0]?.value ?? "").join("");
    })()`,
  });
  sw.close();
  return {
    errors: errors.filter((message) => String(message).includes("offscreen document")),
    ready: ready.result?.value === true,
    text: converted.result?.value ?? "",
  };
}

async function watchWorker(extensionId) {
  let lastError = "service worker socket failed";
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      return await attachWorker(extensionId);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      await delay(200);
    }
  }
  throw new Error(lastError);
}

async function attachWorker(extensionId) {
  const worker = await waitForWorker(extensionId);
  const sw = await openSocket(worker.webSocketDebuggerUrl);
  const errors = [];
  sw.addEventListener("message", (event) => {
    const message = JSON.parse(event.data.toString());
    if (message.method === "Runtime.exceptionThrown") {
      errors.push(
        message.params.exceptionDetails?.exception?.description ||
          message.params.exceptionDetails?.text ||
          "exception",
      );
    }
  });
  await send(sw, "Runtime.enable", {});
  return { sw, errors };
}

function openSocket(url) {
  const socket = new WebSocket(url);
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve(socket));
    socket.addEventListener("error", () => reject(new Error(`websocket failed: ${url}`)));
  });
}

async function waitForEngine(extensionId) {
  for (let i = 0; i < 50; i++) {
    const engine = (await listTargets()).find(
      (target) => target.url.includes(extensionId) && target.url.includes("offscreen.html"),
    );
    if (engine) {
      return engine;
    }
    await delay(100);
  }
  throw new Error(`engine document not found\n${stderr}`);
}

async function waitForWorker(extensionId) {
  for (let i = 0; i < 50; i++) {
    const worker = (await listTargets()).find(
      (target) => target.type === "service_worker" && target.url.includes(extensionId),
    );
    if (worker) {
      return worker;
    }
    await delay(100);
  }
  throw new Error(`service worker not found\n${stderr}`);
}

async function listTargets() {
  return fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
}

async function waitForVersion() {
  for (let i = 0; i < 80; i++) {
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
  throw new Error(`chrome debugger did not start\n${stderr}`);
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
