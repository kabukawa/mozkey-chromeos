import { mkdtempSync, rmSync, cpSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const chrome = process.env.CHROME ?? "/usr/local/bin/chrome";
const port = 9223;
const profile = mkdtempSync(join(tmpdir(), "mozkey-offscreen-"));
const unpacked = mkdtempSync(join(tmpdir(), "mozkey-unpacked-"));
cpSync(dist, unpacked, { recursive: true });
assertTwoEngines(dist);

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
  report("fresh", fresh);

  const previous = await downloadPreviousRelease();
  rmSync(unpacked, { recursive: true, force: true });
  cpSync(previous, unpacked, { recursive: true });
  const previousLoad = await send(browser, "Extensions.loadUnpacked", { path: unpacked });
  await delay(1200);
  const saved = await seedPreviousState(previousLoad.id);
  rmSync(unpacked, { recursive: true, force: true });
  cpSync(dist, unpacked, { recursive: true });
  const reloaded = await loadAndCheck(browser, unpacked, "previous release overwrite", previousLoad.id);
  report("upgrade", reloaded);
  await assertStoredState(reloaded.id, saved);

  const restarted = await restartWorker(browser, reloaded.id);
  report("restart", restarted);

  const concurrent = await concurrentStart(browser, reloaded.id);
  report("concurrent", concurrent);

  const shortcut = await assignShortcut(browser, reloaded.id);
  report("shortcut", shortcut);

  browser.close();
} finally {
  child.kill("SIGTERM");
  await delay(400);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(unpacked, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

function assertTwoEngines(rootDir) {
  const manifest = JSON.parse(readFileSync(join(rootDir, "manifest.json"), "utf8"));
  const components = manifest.input_components ?? [];
  const ids = components.map((component) => component.id);
  if (ids.join(",") !== "mozkey_hiragana,mozkey_direct") {
    throw new Error(`expected two Mozkey engines, got ${JSON.stringify(ids)}`);
  }
  for (const component of components) {
    if (component.language !== "ja" || JSON.stringify(component.layouts) !== JSON.stringify(["jp"])) {
      throw new Error(`engine layout is not ja/jp: ${JSON.stringify(component)}`);
    }
  }
}

async function seedPreviousState(extensionId) {
  const worker = await waitForWorker(extensionId);
  const sw = await openSocket(worker.webSocketDebuggerUrl);
  const saved = await send(sw, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      await chrome.runtime.sendMessage({ mozkey: "engine", op: "ready" });
      await chrome.runtime.sendMessage({
        mozkey: "engine",
        op: "replaceUserDictionary",
        entries: [{ reading: "もずきー", word: "Mozkey辞書" }],
      });
      await chrome.runtime.sendMessage({
        mozkey: "engine",
        op: "commit",
        reading: "にほん",
        choices: [0],
      });
      const profile = await chrome.runtime.sendMessage({ mozkey: "engine", op: "exportProfile" });
      const userDictionary = [{ reading: "もずきー", word: "Mozkey辞書" }];
      await chrome.storage.local.set({ profile, userDictionary });
      return { profile, userDictionary };
    })()`,
  });
  sw.close();
  if (!saved.result?.value?.profile || !saved.result?.value?.userDictionary) {
    throw new Error(`could not seed previous release state: ${JSON.stringify(saved.result?.value ?? saved)}`);
  }
  return saved.result.value;
}

async function assertStoredState(extensionId, saved) {
  const worker = await waitForWorker(extensionId);
  const sw = await openSocket(worker.webSocketDebuggerUrl);
  const stored = await send(sw, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `chrome.storage.local.get(["profile", "userDictionary"])`,
  });
  const value = stored.result?.value ?? {};
  if (JSON.stringify(value.userDictionary) !== JSON.stringify(saved.userDictionary)) {
    sw.close();
    throw new Error(`user dictionary was not kept: ${JSON.stringify(value.userDictionary)}`);
  }
  if (!saved.profile?.files || !value.profile || typeof value.profile !== "object" || !value.profile.files) {
    sw.close();
    throw new Error("learning profile was not kept");
  }
  const converted = await send(sw, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const result = await chrome.runtime.sendMessage({
        mozkey: "engine",
        op: "convert",
        reading: "もずきー",
      });
      return (result?.segments ?? []).flatMap((segment) => (segment.candidates ?? []).map((candidate) => candidate.value));
    })()`,
  });
  sw.close();
  if (!(converted.result?.value ?? []).includes("Mozkey辞書")) {
    throw new Error(`kept dictionary was not used: ${JSON.stringify(converted.result?.value)}`);
  }
  console.log("upgrade storage ok");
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
  watched.close();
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
  watched.close();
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
  watched.close();
  if (result.result?.value?.some((status) => status !== "fulfilled")) {
    throw new Error(`concurrent start rejected: ${JSON.stringify(result.result?.value)}`);
  }
  return checked;
}

async function assignShortcut(browser, extensionId) {
  const watched = await watchWorker(extensionId);
  const shortcuts = await send(browser, "Target.createTarget", {
    url: "chrome://extensions/shortcuts",
  });
  await delay(1200);
  const pageTarget = (await listTargets()).find((target) => target.id === shortcuts.targetId);
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error("shortcuts page not found");
  }
  const page = await openSocket(pageTarget.webSocketDebuggerUrl);
  const probe = await send(browser, "Target.createTarget", {
    url: `chrome-extension://${extensionId}/extension/options.html`,
  });
  await delay(600);
  const probeTarget = (await listTargets()).find((target) => target.id === probe.targetId);
  const probePage = await openSocket(probeTarget.webSocketDebuggerUrl);
  const inactive = await send(probePage, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `chrome.runtime.sendMessage({ mozkey: "refresh-ime-ui" })`,
  });
  probePage.close();
  if (inactive.result?.value?.ok !== true) {
    page.close();
    watched.close();
    throw new Error(`inactive IME refresh failed: ${JSON.stringify(inactive.result?.value ?? inactive)}`);
  }
  const assigned = await send(page, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `new Promise((resolve) => {
      chrome.developerPrivate.updateExtensionCommand({
        extensionId: ${JSON.stringify(extensionId)},
        commandName: "toggle-input-mode",
        keybinding: "Ctrl+Shift+Y",
      }, () => resolve(chrome.runtime.lastError ? chrome.runtime.lastError.message : "assigned"));
    })`,
  });
  if (assigned.result?.value !== "assigned") {
    page.close();
    watched.close();
    throw new Error(`shortcut assign failed: ${JSON.stringify(assigned.result?.value ?? assigned)}`);
  }
  const commands = await send(watched.sw, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: "chrome.commands.getAll()",
  });
  const shortcut = (commands.result?.value ?? []).find((command) => command.name === "toggle-input-mode")?.shortcut ?? "";
  if (shortcut !== "Ctrl+Shift+Y") {
    page.close();
    watched.close();
    throw new Error(`shortcut was not stored: ${JSON.stringify(commands.result?.value)}`);
  }
  const runtimeErrors = await send(page, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `new Promise((resolve) => {
      chrome.developerPrivate.getExtensionsInfo({}, (list) => {
        const ext = list.find((item) => item.id === ${JSON.stringify(extensionId)});
        resolve((ext?.runtimeErrors ?? []).map((error) => error.message ?? String(error)));
      });
    })`,
  });
  if ((runtimeErrors.result?.value ?? []).length > 0) {
    page.close();
    watched.close();
    throw new Error(`shortcut assignment left extension errors: ${JSON.stringify(runtimeErrors.result?.value)}`);
  }
  const options = await send(browser, "Target.createTarget", {
    url: `chrome-extension://${extensionId}/extension/options.html`,
  });
  await delay(600);
  const optionsTarget = (await listTargets()).find((target) => target.id === options.targetId);
  const optionsPage = await openSocket(optionsTarget.webSocketDebuggerUrl);
  const toggled = await send(optionsPage, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `chrome.runtime.sendMessage({ mozkey: "toggle-input-mode" })`,
  });
  const shown = await send(optionsPage, "Runtime.evaluate", {
    awaitPromise: true,
    returnByValue: true,
    expression: `new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        const text = document.querySelector("#shortcut-status")?.textContent ?? "";
        if (text.includes("Ctrl+Shift+Y") || Date.now() - started > 3000) resolve(text);
        else setTimeout(tick, 50);
      };
      tick();
    })`,
  });
  optionsPage.close();
  page.close();
  await delay(500);
  const checked = await engineCheck(browser, extensionId, watched.errors);
  watched.close();
  if (toggled.result?.value?.ok !== true) {
    throw new Error(`toggle command failed: ${JSON.stringify(toggled.result?.value ?? toggled)}`);
  }
  if (!String(shown.result?.value ?? "").includes("Ctrl+Shift+Y")) {
    throw new Error(`options page did not show the shortcut: ${JSON.stringify(shown.result?.value)}`);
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
    errors,
    ready: ready.result?.value === true,
    text: converted.result?.value ?? "",
  };
}

async function downloadPreviousRelease() {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "mozkey-chromeos-verify",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(
    "https://api.github.com/repos/kabukawa/mozkey-chromeos/releases/tags/v0.1.5",
    { headers },
  );
  if (!response.ok) {
    throw new Error(`previous release lookup failed: ${response.status}`);
  }
  const release = await response.json();
  const asset = (release.assets ?? []).find((item) => String(item.name).endsWith(".zip"));
  if (!asset?.browser_download_url) {
    throw new Error("previous release zip is missing");
  }
  const zipResponse = await fetch(asset.browser_download_url);
  if (!zipResponse.ok) {
    throw new Error(`previous release download failed: ${zipResponse.status}`);
  }
  const dir = mkdtempSync(join(tmpdir(), "mozkey-previous-"));
  const zipPath = join(dir, "previous.zip");
  writeFileSync(zipPath, Buffer.from(await zipResponse.arrayBuffer()));
  const unpackedPrevious = join(dir, "unpacked");
  const unzip = spawnSync("unzip", ["-q", zipPath, "-d", unpackedPrevious], { encoding: "utf8" });
  if (unzip.status !== 0) {
    throw new Error(`previous release unzip failed: ${unzip.stderr}`);
  }
  console.log("previous release", release.tag_name);
  return unpackedPrevious;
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
  const errors = [];
  const sockets = [];
  const sw = await attachTarget(worker.webSocketDebuggerUrl, errors);
  sockets.push(sw);
  const engine = await waitForEngine(extensionId).catch(() => null);
  if (engine?.webSocketDebuggerUrl) {
    sockets.push(await attachTarget(engine.webSocketDebuggerUrl, errors));
  }
  return {
    sw,
    errors,
    close() {
      for (const socket of sockets) {
        socket.close();
      }
    },
  };
}

async function attachTarget(url, errors) {
  const socket = await openSocket(url);
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data.toString());
    if (message.method === "Runtime.exceptionThrown") {
      errors.push(
        message.params.exceptionDetails?.exception?.description ||
          message.params.exceptionDetails?.text ||
          "exception",
      );
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      errors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));
    }
  });
  await send(socket, "Runtime.enable", {});
  return socket;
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
