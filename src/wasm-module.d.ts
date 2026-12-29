declare module "*/mozkey_core.js" {
  const createMozkeyModule: (options?: {
    wasmBinary?: ArrayBuffer;
    locateFile?: (path: string) => string;
  }) => Promise<import("./engine/wasm_converter.ts").MozkeyModule>;
  export default createMozkeyModule;
}
