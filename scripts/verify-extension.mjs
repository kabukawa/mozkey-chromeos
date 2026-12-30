import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const profile = mkdtempSync(join(tmpdir(), "mozkey-chrome-"));
const chrome = process.env.CHROME ?? "/usr/local/bin/chrome";
const port = 9222;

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
  const loaded = await send(browser, "Extensions.loadUnpacked", { path: dist });
  const extensionId = loaded.id;
  if (typeof extensionId !== "string") {
    throw new Error(`loadUnpacked failed: ${JSON.stringify(loaded)}`);
  }
  const value = await waitForEngineReady(extensionId);
  browser.close();
  if (!value || value.ok !== 1) {
    throw new Error(`engine initialization failed: ${JSON.stringify(value)}`);
  }
  console.log("extension loaded", extensionId);
  console.log("engine initialized", value.ok);
} finally {
  child.kill("SIGTERM");
  await delay(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function waitForVersion() {
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // Chrome is still starting.
    }
    await delay(250);
  }
  throw new Error(`chrome debugger did not start\n${stderr}`);
}

async function waitForEngineReady(extensionId) {
  let lastError = "timeout";
  for (let attempt = 0; attempt < 8; attempt++) {
    const engine = await waitForEngine(extensionId);
    const page = await openSocket(engine.webSocketDebuggerUrl);
    try {
      const result = await send(page, "Runtime.evaluate", {
        expression: `(async () => {
          for (let i = 0; i < 50; i++) {
            if (globalThis.mozkeyEngineReady) return { ok: 1 };
            if (globalThis.mozkeyEngineError) return { ok: 0, error: globalThis.mozkeyEngineError };
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          return { ok: 0, error: "timeout" };
        })()`,
        returnByValue: true,
        awaitPromise: true,
      });
      page.close();
      return result.result?.value;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      page.close();
      if (!lastError.includes("Execution context was destroyed")) {
        throw error;
      }
      await delay(250);
    }
  }
  return { ok: 0, error: lastError };
}

async function waitForEngine(extensionId) {
  for (let i = 0; i < 40; i++) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
    const engine = targets.find(
      (target) =>
        typeof target.url === "string" &&
        target.url.includes(extensionId) &&
        target.url.includes("offscreen.html"),
    );
    if (engine) {
      return engine;
    }
    await delay(250);
  }
  throw new Error(`extension engine document not found\n${stderr}`);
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
