import {
  createEngineInitError,
  createInvalidStateError,
  createTranscriptionError,
  createUnsupportedEnvironmentError,
} from "./errors.js";
import type {
  ScribeContext,
  ScribeTranscriptEventPayload,
  TinyAsrRuntime,
  TinyAsrRuntimeCallbacks,
  TinyAsrRuntimeInitParams,
  TranscriptionResult,
} from "./types.js";

export type WorkerRequestMessage =
  | {
      type: "init";
      id: number;
      wasm: ArrayBuffer;
      model: ArrayBuffer;
      vad?: ArrayBuffer;
      language?: string;
    }
  | { type: "start"; id: number; context?: ScribeContext | null }
  | { type: "setContext"; id: number; context: ScribeContext | null }
  | { type: "push"; chunk: Float32Array }
  | { type: "stop"; id: number }
  | { type: "transcribe"; id: number; pcm16k: Float32Array; context?: ScribeContext | null }
  | { type: "dispose" };

export type WorkerOutboundMessage =
  | { type: "ready"; id: number }
  | { type: "ack"; id: number }
  | { type: "partial"; text: string }
  | { type: "event"; event: ScribeTranscriptEventPayload }
  | { type: "final"; id?: number; result: TranscriptionResult }
  | { type: "error"; id?: number; message: string };

export interface WorkerTinyAsrRuntimeOptions {
  workerUrl?: string | URL;
  workerFactory?: () => Worker;
}

interface PendingRequest {
  kind: "init" | "start" | "setContext" | "stop" | "transcribe";
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

function getDefaultWorkerFactory(workerUrl?: string | URL): (() => Worker) | undefined {
  if (typeof globalThis.Worker !== "function" || !workerUrl) {
    return undefined;
  }
  return () => new globalThis.Worker(workerUrl, { type: "module" });
}

export function createWorkerTinyAsrRuntime(
  options: WorkerTinyAsrRuntimeOptions = {},
): TinyAsrRuntime {
  let worker: Worker | null = null;
  let callbacks: TinyAsrRuntimeCallbacks = {};
  let nextId = 1;
  let disposed = false;
  const pending = new Map<number, PendingRequest>();

  const rejectAllPending = (error: Error): void => {
    for (const [id, request] of pending.entries()) {
      pending.delete(id);
      request.reject(error);
    }
  };

  const ensureWorker = (): Worker => {
    if (disposed) {
      throw createInvalidStateError("TinyASR worker runtime has been disposed.");
    }
    if (!worker) {
      throw createInvalidStateError("TinyASR worker runtime is not initialized.");
    }
    return worker;
  };

  const sendRequest = <T>(
    kind: PendingRequest["kind"],
    buildMessage: (id: number) => { message: WorkerRequestMessage; transfer?: Transferable[] },
  ): Promise<T> => {
    const activeWorker = ensureWorker();
    const id = nextId;
    nextId += 1;

    return new Promise<T>((resolve, reject) => {
      pending.set(id, {
        kind,
        resolve: resolve as (value: unknown) => void,
        reject,
      });

      try {
        const { message, transfer } = buildMessage(id);
        if (transfer && transfer.length > 0) {
          activeWorker.postMessage(message, transfer);
        } else {
          activeWorker.postMessage(message);
        }
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  };

  const handleMessage = (event: MessageEvent<WorkerOutboundMessage>): void => {
    const data = event.data;

    if (data.type === "ready" || data.type === "ack") {
      const req = pending.get(data.id);
      if (req) {
        pending.delete(data.id);
        req.resolve(undefined);
      }
      return;
    }

    if (data.type === "partial") {
      callbacks.onPartial?.(data.text);
      return;
    }

    if (data.type === "event") {
      callbacks.onEvent?.(data.event);
      return;
    }

    if (data.type === "final") {
      callbacks.onFinal?.(data.result);
      if (data.id !== undefined) {
        const req = pending.get(data.id);
        if (req) {
          pending.delete(data.id);
          req.resolve(data.result);
        }
      }
      return;
    }

    if (data.type === "error") {
      const req = data.id !== undefined ? pending.get(data.id) : undefined;
      const err =
        req?.kind === "init"
          ? createEngineInitError(new Error(data.message))
          : createTranscriptionError(new Error(data.message));

      if (data.id !== undefined && req) {
        pending.delete(data.id);
        req.reject(err);
      }
      callbacks.onError?.(err);
    }
  };

  return {
    async init(
      params: TinyAsrRuntimeInitParams,
      runtimeCallbacks: TinyAsrRuntimeCallbacks,
    ): Promise<void> {
      if (disposed) {
        throw createInvalidStateError("TinyASR worker runtime has been disposed.");
      }

      const factory =
        "workerFactory" in options
          ? options.workerFactory
          : getDefaultWorkerFactory(options.workerUrl);

      if (!factory) {
        throw createUnsupportedEnvironmentError(
          "Web Worker API or workerUrl is unavailable in this environment.",
        );
      }

      callbacks = runtimeCallbacks;
      const createdWorker = factory();
      worker = createdWorker;
      createdWorker.onmessage = handleMessage;
      createdWorker.onerror = (event) => {
        const hasPendingInit = Array.from(pending.values()).some((r) => r.kind === "init");
        const cause = new Error(event.message || "Worker runtime error");
        const err = hasPendingInit ? createEngineInitError(cause) : createTranscriptionError(cause);
        rejectAllPending(err);
        callbacks.onError?.(err);
      };

      const transfer: Transferable[] = [params.wasm, params.model];
      if (params.vad) {
        transfer.push(params.vad);
      }

      try {
        await sendRequest<void>("init", (id) => ({
          message: {
            type: "init",
            id,
            wasm: params.wasm,
            model: params.model,
            vad: params.vad,
            language: params.language,
          },
          transfer,
        }));
      } catch (error) {
        if (worker === createdWorker) {
          createdWorker.onmessage = null;
          createdWorker.onerror = null;
          createdWorker.terminate();
          worker = null;
        }
        throw error;
      }
    },

    async startStream(context?: ScribeContext | null): Promise<void> {
      await sendRequest<void>("start", (id) => ({
        message:
          context !== undefined
            ? { type: "start", id, context }
            : { type: "start", id },
      }));
    },

    async setContext(context: ScribeContext | null): Promise<void> {
      await sendRequest<void>("setContext", (id) => ({
        message: { type: "setContext", id, context },
      }));
    },

    pushAudio(chunk: Float32Array): void {
      const activeWorker = ensureWorker();
      activeWorker.postMessage({ type: "push", chunk } satisfies WorkerRequestMessage, [
        chunk.buffer,
      ]);
    },

    async stopStream(): Promise<TranscriptionResult> {
      return sendRequest<TranscriptionResult>("stop", (id) => ({
        message: { type: "stop", id },
      }));
    },

    async transcribeBuffer(
      pcm16k: Float32Array,
      context?: ScribeContext | null,
    ): Promise<TranscriptionResult> {
      return sendRequest<TranscriptionResult>("transcribe", (id) => ({
        message:
          context !== undefined
            ? { type: "transcribe", id, pcm16k, context }
            : { type: "transcribe", id, pcm16k },
        transfer: [pcm16k.buffer],
      }));
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      rejectAllPending(createInvalidStateError("TinyASR worker runtime was disposed."));
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
        worker = null;
      }
    },
  };
}
