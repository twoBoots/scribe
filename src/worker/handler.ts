import type { ScribeTranscriptEventPayload } from "../core/types.js";
import type { WorkerOutboundMessage, WorkerRequestMessage } from "../core/worker-runtime.js";
import { maybeDecompressGzip } from "./gzip.js";
import { createWasmTinyAsrEngine, type TinyAsrEngine } from "./wasm-engine.js";

export interface TinyAsrWorkerEngineCallbacks {
  onEvent: (event: ScribeTranscriptEventPayload) => void;
}

export interface TinyAsrWorkerHandlerOptions {
  postMessage: (message: WorkerOutboundMessage) => void;
  engineFactory?: (callbacks: TinyAsrWorkerEngineCallbacks) => TinyAsrEngine;
  decompress?: (buffer: ArrayBuffer) => Promise<ArrayBuffer>;
}

export interface TinyAsrWorkerHandler {
  handleMessage(message: WorkerRequestMessage): Promise<void>;
  dispose(): Promise<void>;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createTinyAsrWorkerHandler(
  options: TinyAsrWorkerHandlerOptions,
): TinyAsrWorkerHandler {
  const {
    postMessage,
    engineFactory = (callbacks) => createWasmTinyAsrEngine({ onEvent: callbacks.onEvent }),
    decompress = (buffer: ArrayBuffer) => maybeDecompressGzip(buffer),
  } = options;

  let engine: TinyAsrEngine | null = null;
  let initialized = false;
  let isStreaming = false;
  let lastPartial = "";
  let usesTypedEvents = false;
  let disposed = false;
  let queue: Promise<void> = Promise.resolve();

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const previous = queue;
    const current = (async () => {
      await previous;
      await task();
    })();
    queue = (async () => {
      try {
        await current;
      } catch {
        // Keep subsequent queued tasks running even if an earlier task rejected.
      }
    })();
    return current;
  };

  const safeDisposeEngine = async (target: TinyAsrEngine | null): Promise<void> => {
    if (!target) {
      return;
    }
    try {
      await target.dispose();
    } catch {
      // Suppress disposal errors during cleanup.
    }
  };

  const disposeInternal = async (): Promise<void> => {
    if (disposed) {
      return;
    }
    disposed = true;
    initialized = false;
    isStreaming = false;
    lastPartial = "";
    usesTypedEvents = false;

    const active = engine;
    engine = null;
    await safeDisposeEngine(active);
  };

  const processMessage = async (message: WorkerRequestMessage): Promise<void> => {
    if (message.type === "dispose") {
      await disposeInternal();
      return;
    }

    if (disposed) {
      if (message.type !== "push") {
        postMessage({
          type: "error",
          id: message.id,
          message: "TinyASR worker has been disposed.",
        });
      }
      return;
    }

    if (message.type === "init") {
      if (engine) {
        const previous = engine;
        engine = null;
        initialized = false;
        isStreaming = false;
        lastPartial = "";
        usesTypedEvents = false;
        await safeDisposeEngine(previous);
      }

      let nextEngine: TinyAsrEngine | null = null;
      try {
        const model = await decompress(message.model);
        const vad = message.vad ? await decompress(message.vad) : undefined;
        nextEngine = engineFactory({
          onEvent: (event) => {
            usesTypedEvents = true;
            if (!disposed) {
              postMessage({ type: "event", event });
            }
          },
        });
        await nextEngine.init({
          wasm: message.wasm,
          model,
          vad,
          language: message.language,
        });
        engine = nextEngine;
        initialized = true;
        isStreaming = false;
        lastPartial = "";
        postMessage({ type: "ready", id: message.id });
      } catch (error) {
        await safeDisposeEngine(nextEngine);
        engine = null;
        initialized = false;
        isStreaming = false;
        lastPartial = "";
        postMessage({ type: "error", id: message.id, message: toErrorMessage(error) });
      }
      return;
    }

    if (!initialized || !engine) {
      if (message.type === "push") {
        postMessage({ type: "error", message: "TinyASR worker is not initialized." });
      } else {
        postMessage({
          type: "error",
          id: message.id,
          message: "TinyASR worker is not initialized.",
        });
      }
      return;
    }

    if (message.type === "start") {
      try {
        await engine.startStream(message.context);
        isStreaming = true;
        lastPartial = "";
        postMessage({ type: "ack", id: message.id });
      } catch (error) {
        isStreaming = false;
        lastPartial = "";
        postMessage({ type: "error", id: message.id, message: toErrorMessage(error) });
      }
      return;
    }

    if (message.type === "setContext") {
      try {
        if (isStreaming) {
          await engine.setContext?.(message.context);
        }
        postMessage({ type: "ack", id: message.id });
      } catch (error) {
        postMessage({ type: "error", id: message.id, message: toErrorMessage(error) });
      }
      return;
    }

    if (message.type === "push") {
      if (!isStreaming) {
        postMessage({ type: "error", message: "TinyASR streaming session is not active." });
        return;
      }
      if (message.chunk.length === 0) {
        return;
      }
      try {
        const partial = await engine.pushAudio(message.chunk);
        if (!usesTypedEvents && partial && partial !== lastPartial) {
          lastPartial = partial;
          postMessage({ type: "partial", text: partial });
        }
      } catch (error) {
        postMessage({ type: "error", message: toErrorMessage(error) });
      }
      return;
    }

    if (message.type === "stop") {
      if (!isStreaming) {
        postMessage({
          type: "error",
          id: message.id,
          message: "TinyASR streaming session is not active.",
        });
        return;
      }
      isStreaming = false;
      lastPartial = "";
      try {
        const result = await engine.stopStream();
        postMessage({ type: "final", id: message.id, result });
      } catch (error) {
        postMessage({ type: "error", id: message.id, message: toErrorMessage(error) });
      }
      return;
    }

    if (message.type === "transcribe") {
      try {
        const result = await engine.transcribeBuffer(message.pcm16k, message.context);
        postMessage({ type: "final", id: message.id, result });
      } catch (error) {
        postMessage({ type: "error", id: message.id, message: toErrorMessage(error) });
      }
    }
  };

  return {
    handleMessage(message: WorkerRequestMessage): Promise<void> {
      return enqueue(() => processMessage(message));
    },

    dispose(): Promise<void> {
      return enqueue(() => disposeInternal());
    },
  };
}
