import type { ImeView } from "../session/ime.ts";

export type SurfacePainter = {
  commitText(contextId: number, text: string): Promise<void>;
  clearComposition(contextId: number): Promise<void>;
  setComposition(contextId: number, text: string): Promise<void>;
  showCandidates(contextId: number, view: ImeView): Promise<void>;
  hideCandidateWindow(): Promise<void>;
};

export class ImeSurface {
  private readonly painter: SurfacePainter;
  private readonly schedule: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  private readonly cancel: (timer: ReturnType<typeof setTimeout>) => void;
  private contextId: number | null = null;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    painter: SurfacePainter,
    schedule: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout> = (callback, delayMs) =>
      setTimeout(callback, delayMs),
    cancel: (timer: ReturnType<typeof setTimeout>) => void = (timer) => {
      clearTimeout(timer);
    },
  ) {
    this.painter = painter;
    this.schedule = schedule;
    this.cancel = cancel;
  }

  focus(contextId: number): void {
    this.contextId = contextId;
  }

  currentContext(): number | null {
    return this.contextId;
  }

  currentGeneration(): number {
    return this.generation;
  }

  cancelLiveConversion(): void {
    if (this.timer === null) {
      return;
    }
    this.cancel(this.timer);
    this.timer = null;
  }

  scheduleLiveConversion(delayMs: number, enabled: boolean, run: (generation: number) => Promise<void>): void {
    this.cancelLiveConversion();
    if (!enabled) {
      return;
    }
    const generation = this.generation;
    this.timer = this.schedule(() => {
      this.timer = null;
      if (generation !== this.generation || this.contextId === null) {
        return;
      }
      void run(generation);
    }, delayMs);
  }

  async dismiss(): Promise<void> {
    this.generation += 1;
    this.cancelLiveConversion();
    const contextId = this.contextId;
    if (contextId !== null) {
      await this.painter.clearComposition(contextId);
    }
    await this.painter.hideCandidateWindow();
  }

  async blur(): Promise<void> {
    await this.dismiss();
    this.contextId = null;
  }

  async render(view: ImeView, generation: number): Promise<void> {
    const contextId = this.contextId;
    if (contextId === null || generation !== this.generation) {
      return;
    }
    if (view.commit !== null) {
      await this.painter.commitText(contextId, view.commit);
    }
    if (generation !== this.generation || this.contextId !== contextId) {
      await this.painter.hideCandidateWindow();
      return;
    }
    if (view.composition.length === 0) {
      await this.painter.clearComposition(contextId);
    } else {
      await this.painter.setComposition(contextId, view.composition);
    }
    if (generation !== this.generation || this.contextId !== contextId) {
      await this.painter.hideCandidateWindow();
      return;
    }
    if (view.showCandidates) {
      await this.painter.showCandidates(contextId, view);
      if (generation !== this.generation || this.contextId !== contextId) {
        await this.painter.hideCandidateWindow();
      }
      return;
    }
    await this.painter.hideCandidateWindow();
  }
}
