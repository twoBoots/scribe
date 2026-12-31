import { describe, expect, it, vi } from "vitest";
import { ScribeError } from "./errors.js";
import type { WorkerOutboundMessage, WorkerRequestMessage } from "./worker-runtime.js";
import { createWorkerTinyAsrRuntime } from "./worker-runtime.js";

class MockWorker {
  onmessage: ((event: MessageEvent<WorkerOutboundMessage>) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  readonly posted: Array<{ message: WorkerRequestMessage; transfer?: Transferable[] }> = [];
  terminated = false;

  postMessage(message: WorkerRequestMessage, transfer?: Transferable[]): void {
    this.posted.push({ message, transfer });
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: WorkerOutboundMessage): void {
    this.onmessage?.({ data } as MessageEvent<WorkerOutboundMessage>);
  }

  emitError(message: string): void {
    this.onerror?.({ message });
  }
}

function getRequestId(message: WorkerRequestMessage): number {
  if ("id" in message) {
    return message.id;
  }
  throw new Error(`Expected message with id, got ${message.type}`);
}

describe("WorkerTinyAsrRuntime", () => {
  it("should throw UNSUPPORTED_ENVIRONMENT when Worker API is unavailable", async () => {
    const runtime = createWorkerTinyAsrRuntime({ workerFactory: undefined });
    await expect(
      runtime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {}),
    ).rejects.toMatchObject({
      name: "ScribeError",
      code: "UNSUPPORTED_ENVIRONMENT",
    });
  });

  it("should initialize worker, transfer buffers, stream audio, and emit partial/final results", async () => {
    const worker = new MockWorker();
    const onPartial = vi.fn();
    const onFinal = vi.fn();

    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    const wasm = new ArrayBuffer(8);
    const model = new ArrayBuffer(16);
    const initPromise = runtime.init({ wasm, model, language: "en" }, { onPartial, onFinal });

    expect(worker.posted).toHaveLength(1);
    const initMsg = worker.posted[0]!;
    expect(initMsg.message.type).toBe("init");
    expect(initMsg.transfer).toEqual([wasm, model]);

    worker.emitMessage({ type: "ready", id: getRequestId(initMsg.message) });
    await initPromise;

    const startPromise = runtime.startStream();
    const startMsg = worker.posted[1]!;
    expect(startMsg.message.type).toBe("start");
    worker.emitMessage({ type: "ack", id: getRequestId(startMsg.message) });
    await startPromise;

    const chunk = new Float32Array([0.1, 0.2, 0.3]);
    runtime.pushAudio(chunk);
    const pushMsg = worker.posted[2]!;
    expect(pushMsg.message.type).toBe("push");
    expect(pushMsg.transfer).toEqual([chunk.buffer]);

    worker.emitMessage({ type: "partial", text: "hello wor" });
    expect(onPartial).toHaveBeenCalledWith("hello wor");

    const stopPromise = runtime.stopStream();
    const stopMsg = worker.posted[3]!;
    expect(stopMsg.message.type).toBe("stop");
    worker.emitMessage({
      type: "final",
      id: getRequestId(stopMsg.message),
      result: {
        transcript: "hello world",
        segments: [{ text: "hello world", isFinal: true }],
      },
    });

    const result = await stopPromise;
    expect(result.transcript).toBe("hello world");
    expect(onFinal).toHaveBeenCalledWith(result);
  });

  it("should transcribe a full PCM buffer and return TranscriptionResult", async () => {
    const worker = new MockWorker();
    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    const initPromise = runtime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {});
    worker.emitMessage({ type: "ready", id: getRequestId(worker.posted[0]!.message) });
    await initPromise;

    const pcm = new Float32Array([0.25, -0.25]);
    const txPromise = runtime.transcribeBuffer(pcm);
    const txMsg = worker.posted[1]!;
    expect(txMsg.message.type).toBe("transcribe");
    expect(txMsg.transfer).toEqual([pcm.buffer]);

    worker.emitMessage({
      type: "final",
      id: getRequestId(txMsg.message),
      result: {
        transcript: "test clip",
        segments: [{ text: "test clip", startMs: 0, endMs: 500, isFinal: true }],
      },
    });

    const res = await txPromise;
    expect(res.transcript).toBe("test clip");
    expect(res.segments).toHaveLength(1);
  });

  it("should reject pending calls and notify onError when worker reports error or crashes", async () => {
    const worker = new MockWorker();
    const onError = vi.fn();
    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    const initPromise = runtime.init(
      { wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) },
      { onError },
    );
    worker.emitMessage({
      type: "error",
      id: getRequestId(worker.posted[0]!.message),
      message: "WASM compile failed",
    });

    await expect(initPromise).rejects.toBeInstanceOf(ScribeError);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(worker.terminated).toBe(true);

    // Worker crash during active session rejects pending requests with TRANSCRIPTION_FAILED
    const worker2 = new MockWorker();
    const runtime2 = createWorkerTinyAsrRuntime({
      workerFactory: () => worker2 as unknown as Worker,
    });
    const init2 = runtime2.init(
      { wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) },
      { onError },
    );
    worker2.emitMessage({ type: "ready", id: getRequestId(worker2.posted[0]!.message) });
    await init2;

    const txPromise = runtime2.transcribeBuffer(new Float32Array([0.1]));
    worker2.emitError("Worker crashed");
    await expect(txPromise).rejects.toMatchObject({
      name: "ScribeError",
      code: "TRANSCRIPTION_FAILED",
    });
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("should classify worker.onerror during init() as ENGINE_INIT_FAILED and terminate worker", async () => {
    const worker = new MockWorker();
    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    const initPromise = runtime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {});
    worker.emitError("Failed to load worker script");

    await expect(initPromise).rejects.toMatchObject({
      name: "ScribeError",
      code: "ENGINE_INIT_FAILED",
    });
    expect(worker.terminated).toBe(true);
  });

  it("should terminate worker and reject pending calls on dispose", async () => {
    const worker = new MockWorker();
    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    const initPromise = runtime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {});
    worker.emitMessage({ type: "ready", id: getRequestId(worker.posted[0]!.message) });
    await initPromise;

    const pendingTx = runtime.transcribeBuffer(new Float32Array([0.1]));
    runtime.dispose();
    runtime.dispose();

    expect(worker.terminated).toBe(true);
    await expect(pendingTx).rejects.toMatchObject({
      name: "ScribeError",
      code: "INVALID_STATE",
    });
    await expect(
      runtime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {}),
    ).rejects.toMatchObject({
      name: "ScribeError",
      code: "INVALID_STATE",
    });
  });

  it("should transfer optional vad buffer and reject calls before initialization", async () => {
    const worker = new MockWorker();
    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    expect(() => runtime.pushAudio(new Float32Array([0.1]))).toThrow(ScribeError);

    const wasm = new ArrayBuffer(4);
    const model = new ArrayBuffer(4);
    const vad = new ArrayBuffer(4);
    const initPromise = runtime.init({ wasm, model, vad }, {});
    expect(worker.posted[0]!.transfer).toEqual([wasm, model, vad]);
    worker.emitMessage({ type: "ready", id: getRequestId(worker.posted[0]!.message) });
    await initPromise;
  });

  it("should forward typed worker event messages to callbacks.onEvent", async () => {
    const worker = new MockWorker();
    const onEvent = vi.fn();
    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    const initPromise = runtime.init(
      { wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) },
      { onEvent },
    );
    worker.emitMessage({ type: "ready", id: getRequestId(worker.posted[0]!.message) });
    await initPromise;

    worker.emitMessage({
      type: "event",
      event: {
        kind: "commit",
        source: "vad",
        text: "First sentence.",
        segments: [{ text: "First sentence.", startMs: 0, endMs: 900, isFinal: true }],
      },
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith({
      kind: "commit",
      source: "vad",
      text: "First sentence.",
      segments: [{ text: "First sentence.", startMs: 0, endMs: 900, isFinal: true }],
    });
  });

  it("should forward context payloads on startStream, setContext, and transcribeBuffer", async () => {
    const worker = new MockWorker();
    const runtime = createWorkerTinyAsrRuntime({
      workerFactory: () => worker as unknown as Worker,
    });

    const initPromise = runtime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {});
    worker.emitMessage({ type: "ready", id: getRequestId(worker.posted[0]!.message) });
    await initPromise;

    const initialContext = { title: "twoBoots Scribe", description: "TinyASR WASM", score: 2.0 };
    const startPromise = runtime.startStream(initialContext);
    const startMsg = worker.posted[1]!;
    expect(startMsg.message).toMatchObject({ type: "start", context: initialContext });
    worker.emitMessage({ type: "ack", id: getRequestId(startMsg.message) });
    await startPromise;

    const updatedContext = { title: "Cooper SDD", caption: "Spec-driven development" };
    const setContextPromise = runtime.setContext!(updatedContext);
    const setCtxMsg = worker.posted[2]!;
    expect(setCtxMsg.message).toMatchObject({ type: "setContext", context: updatedContext });
    worker.emitMessage({ type: "ack", id: getRequestId(setCtxMsg.message) });
    await setContextPromise;

    const clearContextPromise = runtime.setContext!(null);
    const clearCtxMsg = worker.posted[3]!;
    expect(clearCtxMsg.message).toMatchObject({ type: "setContext", context: null });
    worker.emitMessage({ type: "ack", id: getRequestId(clearCtxMsg.message) });
    await clearContextPromise;

    const fileContext = { title: "Troop", score: 1.8 };
    const pcm = new Float32Array([0.1, -0.1]);
    const txPromise = runtime.transcribeBuffer(pcm, fileContext);
    const txMsg = worker.posted[4]!;
    expect(txMsg.message).toMatchObject({ type: "transcribe", context: fileContext });
    expect(txMsg.transfer).toEqual([pcm.buffer]);
    worker.emitMessage({
      type: "final",
      id: getRequestId(txMsg.message),
      result: { transcript: "Troop", segments: [{ text: "Troop", isFinal: true }] },
    });
    const res = await txPromise;
    expect(res.transcript).toBe("Troop");
  });
});
