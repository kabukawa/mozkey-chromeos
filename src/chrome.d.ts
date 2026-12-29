declare namespace chrome {
  namespace runtime {
    function getURL(path: string): string;
    const onInstalled: { addListener(callback: () => void): void };
  }
  namespace storage {
    const local: {
      get(keys: string | string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
    const onChanged: {
      addListener(
        callback: (
          changes: Record<string, { newValue?: unknown }>,
          area: string,
        ) => void,
      ): void;
    };
  }
  const input: { readonly ime: ImeApi | undefined } | undefined;
}

type ImeApi = {
  onActivate: {
    addListener(callback: (engineId: string) => void): void;
  };
  onFocus: {
    addListener(callback: (context: { contextID: number }) => void): void;
  };
  onBlur: { addListener(callback: () => void): void };
  onReset: { addListener(callback: () => void): void };
  onKeyEvent: {
    addListener(
      callback: (
        engineId: string,
        keyData: {
          key: string;
          type: "keydown" | "keyup";
          shiftKey?: boolean;
          ctrlKey?: boolean;
          altKey?: boolean;
        },
      ) => boolean,
    ): void;
  };
  commitText(parameters: { contextID: number; text: string }): Promise<boolean>;
  clearComposition(parameters: { contextID: number }): Promise<boolean>;
  setComposition(parameters: {
    contextID: number;
    text: string;
    cursor: number;
  }): Promise<boolean>;
  setCandidates(parameters: {
    contextID: number;
    candidates: Array<{ candidate: string; id: number; label?: string }>;
  }): Promise<boolean>;
  setCandidateWindowProperties(parameters: {
    engineID: string;
    properties: Record<string, unknown>;
  }): Promise<boolean>;
};
