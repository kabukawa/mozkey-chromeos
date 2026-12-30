declare namespace chrome {
  namespace runtime {
    function getURL(path: string): string;
    function sendMessage(message: unknown): Promise<unknown>;
    function getContexts(filter: {
      contextTypes: string[];
    }): Promise<Array<{ contextType: string }>>;
    const onInstalled: { addListener(callback: () => void): void };
    const onMessage: {
      addListener(
        callback: (
          message: unknown,
          sender: unknown,
          reply: (response: unknown) => void,
        ) => boolean | void,
      ): void;
    };
  }
  namespace offscreen {
    function createDocument(parameters: {
      url: string;
      reasons: string[];
      justification: string;
    }): Promise<void>;
  }
  namespace commands {
    function getAll(): Promise<Array<{ name?: string; shortcut?: string; description?: string }>>;
    const onCommand: {
      addListener(callback: (command: string) => void): void;
    };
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
  onBlur: { addListener(callback: (contextId: number) => void): void };
  onInputContextUpdate: {
    addListener(callback: (context: { contextID: number; type?: string }) => void): void;
  };
  onReset: { addListener(callback: () => void): void };
  onDeactivated: { addListener(callback: (engineId: string) => void): void };
  onMenuItemActivated: {
    addListener(callback: (engineId: string, name: string) => void): void;
  };
  onCandidateClicked: {
    addListener(
      callback: (engineId: string, candidateId: number, button: string) => void,
    ): void;
  };
  setCursorPosition(parameters: {
    contextID: number;
    candidateID: number;
  }): Promise<boolean>;
  setMenuItems(parameters: {
    engineID: string;
    items: Array<{
      id: string;
      label: string;
      style?: "radio";
      checked?: boolean;
    }>;
  }): Promise<void>;
  updateMenuItems(parameters: {
    engineID: string;
    items: Array<{ id: string; checked?: boolean }>;
  }): Promise<void>;
  onKeyEvent: {
    addListener(
      callback: (
        engineId: string,
        keyData: {
          key: string;
          code?: string;
          keyCode?: number;
          type: "keydown" | "keyup";
          shiftKey?: boolean;
          ctrlKey?: boolean;
          altKey?: boolean;
        },
        requestId: string,
      ) => boolean | undefined,
    ): void;
  };
  keyEventHandled(requestId: string, handled: boolean): void;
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
