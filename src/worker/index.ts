import type { WorkerOutboundMessage, WorkerRequestMessage } from "../core/worker-runtime.js";
import {
  createTinyAsrWorkerHandler,
  type TinyAsrWorkerHandler,
  type TinyAsrWorkerHandlerOptions,
} from "./handler.js";

export { isGzipBuffer, maybeDecompressGzip, type GzipDecompressOptions } from "./gzip.js";
export {
  createTinyAsrWorkerHandler,
  type TinyAsrWorkerHandler,
  type TinyAsrWorkerHandlerOptions,
} from "./handler.js";
export {
  createWasmTinyAsrEngine,
  type TinyAsrEngine,
  type TinyAsrEngineInitParams,
  type TinyAsrWasmExports,
  type WasmTinyAsrEngineOptions,
} from "./wasm-engine.js";

export interface TinyAsrWorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequestMessage>) => void) | null;
  postMessage: (message: WorkerOutboundMessage) => void;
}

export type AttachTinyAsrWorkerOptions = Omit<TinyAsrWorkerHandlerOptions, "postMessage">;

export function isDedicatedWorkerGlobal(): boolean {
  const globalRecord = globalThis as Record<string, unknown>;
  if (typeof globalRecord.window !== "undefined") {
    return false;
  }
  const workerSelf = globalRecord.self as Record<string, unknown> | undefined;
  if (!workerSelf || typeof workerSelf.postMessage !== "function") {
    return false;
  }
  if (typeof globalRecord.WorkerGlobalScope === "function") {
    return (
      workerSelf instanceof (globalRecord.WorkerGlobalScope as new (...args: never[]) => unknown)
    );
  }
  return true;
}

export function attachTinyAsrWorker(
  scope: TinyAsrWorkerScope,
  options: AttachTinyAsrWorkerOptions = {},
): () => Promise<void> {
  const handler: TinyAsrWorkerHandler = createTinyAsrWorkerHandler({
    ...options,
    postMessage: (message) => scope.postMessage(message),
  });

  scope.onmessage = (event: MessageEvent<WorkerRequestMessage>) => {
    void handler.handleMessage(event.data);
  };

  return async () => {
    scope.onmessage = null;
    await handler.dispose();
  };
}

if (isDedicatedWorkerGlobal()) {
  const workerScope = (globalThis as unknown as { self: TinyAsrWorkerScope }).self;
  attachTinyAsrWorker(workerScope);
}
