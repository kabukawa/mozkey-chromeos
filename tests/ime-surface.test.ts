import assert from "node:assert/strict";
import test from "node:test";
import { ImeSurface, type SurfacePainter } from "../src/extension/ime_surface.ts";
import type { ImeView } from "../src/session/ime.ts";

type Call = { readonly name: string; readonly contextId?: number; readonly text?: string };

class FakePainter implements SurfacePainter {
  readonly calls: Call[] = [];
  visible = false;

  async commitText(contextId: number, text: string): Promise<void> {
    this.calls.push({ name: "commit", contextId, text });
  }

  async clearComposition(contextId: number): Promise<void> {
    this.calls.push({ name: "clear", contextId });
  }

  async setComposition(contextId: number, text: string): Promise<void> {
    this.calls.push({ name: "compose", contextId, text });
  }

  async showCandidates(contextId: number): Promise<void> {
    this.visible = true;
    this.calls.push({ name: "show", contextId });
  }

  async hideCandidateWindow(): Promise<void> {
    this.visible = false;
    this.calls.push({ name: "hide" });
  }
}

const candidateView: ImeView = {
  handled: true,
  composition: "私は日本語を話す",
  commit: null,
  candidates: ["私は日本語を話す", "わたしはにほんごをはなす"],
  candidateIndex: 0,
  showCandidates: true,
  candidateNotes: [],
};

function pendingTimer(): {
  schedule: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  cancel: (timer: ReturnType<typeof setTimeout>) => void;
  fire: () => void;
  scheduled: () => boolean;
} {
  let callback: (() => void) | null = null;
  return {
    schedule(next) {
      callback = next;
      return 1 as unknown as ReturnType<typeof setTimeout>;
    },
    cancel() {
      callback = null;
    },
    fire() {
      const next = callback;
      callback = null;
      next?.();
    },
    scheduled() {
      return callback !== null;
    },
  };
}

async function showCandidates(surface: ImeSurface): Promise<void> {
  surface.focus(7);
  await surface.render(candidateView, surface.currentGeneration());
}

test("blur cancels live conversion, clears composition, and hides the candidate window", async () => {
  const painter = new FakePainter();
  const timer = pendingTimer();
  const surface = new ImeSurface(painter, timer.schedule, timer.cancel);
  await showCandidates(surface);
  let ran = false;
  surface.scheduleLiveConversion(228, true, async () => {
    ran = true;
  });
  assert.equal(painter.visible, true);
  await surface.blur();
  timer.fire();
  assert.equal(timer.scheduled(), false);
  assert.equal(ran, false);
  assert.equal(painter.visible, false);
  assert.equal(surface.currentContext(), null);
  assert.deepEqual(
    painter.calls.filter((call) => call.name === "clear" || call.name === "hide").slice(-2),
    [
      { name: "clear", contextId: 7 },
      { name: "hide" },
    ],
  );
});

test("reset and deactivate hide the candidate window and ignore the render that was already in flight", async () => {
  const painter = new FakePainter();
  const surface = new ImeSurface(painter);
  await showCandidates(surface);
  const generation = surface.currentGeneration();
  await surface.dismiss();
  await surface.render(candidateView, generation);
  assert.equal(painter.visible, false);
  assert.equal(surface.currentContext(), 7);
});

test("a live conversion that finishes after dismiss does not reopen the candidate window", async () => {
  const painter = new FakePainter();
  const surface = new ImeSurface(painter);
  await showCandidates(surface);
  const generation = surface.currentGeneration();
  await surface.dismiss();
  await surface.render(candidateView, generation);
  assert.equal(painter.visible, false);
  assert.equal(painter.calls.at(-1)?.name, "hide");
});

test("mode change commits pending text, then clears composition and hides candidates", async () => {
  const painter = new FakePainter();
  const surface = new ImeSurface(painter);
  await showCandidates(surface);
  const generation = surface.currentGeneration();
  await surface.render(
    {
      handled: true,
      composition: "",
      commit: "わたし",
      candidates: [],
      candidateIndex: 0,
      showCandidates: false,
    },
    generation,
  );
  await surface.dismiss();
  assert.equal(painter.visible, false);
  assert.equal(
    painter.calls.some((call) => call.name === "commit" && call.text === "わたし"),
    true,
  );
  assert.equal(painter.calls.at(-1)?.name, "hide");
});
