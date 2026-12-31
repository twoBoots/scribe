import { describe, expect, it, vi } from "vitest";
import type { TranscriptionResult } from "../core/types.js";
import {
  createWorkerTinyAsrRuntime,
  type WorkerOutboundMessage,
  type WorkerRequestMessage,
} from "../core/worker-runtime.js";
import { createTinyAsrWorkerHandler } from "./handler.js";
import type { TinyAsrEngine, TinyAsrEngineInitParams } from "./wasm-engine.js";

function createMockEngine(overrides: Partial<TinyAsrEngine> = {}): TinyAsrEngine {
  return {
    init: vi.fn(async () => {}),
    startStream: vi.fn(async () => {}),
    pushAudio: vi.fn(async () => "hello"),
    stopStream: vi.fn(async () => ({
      transcript: "hello world",
      segments: [{ text: "hello world", isFinal: true }],
    })),
    transcribeBuffer: vi.fn(async () => ({
      transcript: "transcribed audio",
      segments: [{ text: "transcribed audio", isFinal: true }],
    })),
    dispose: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("createTinyAsrWorkerHandler", () => {
  it("should decompress model and optional VAD on init and post ready with correlated id", async () => {
    const messages: WorkerOutboundMessage[] = [];
    const engine = createMockEngine();
    const decompress = vi.fn(async (buf: ArrayBuffer) => {
      const bytes = new Uint8Array(buf);
      return new Uint8Array([...bytes, 99]).buffer;
    });

    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory: () => engine,
      decompress,
    });

    const wasm = new Uint8Array([1, 2]).buffer;
    const model = new Uint8Array([3, 4]).buffer;
    const vad = new Uint8Array([5, 6]).buffer;

    await handler.handleMessage({ type: "init", id: 7, wasm, model, vad, language: "en" });

    expect(decompress).toHaveBeenCalledTimes(2);
    expect(engine.init).toHaveBeenCalledTimes(1);
    const initArgs = (engine.init as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as TinyAsrEngineInitParams;
    expect(initArgs.wasm).toBe(wasm);
    expect(new Uint8Array(initArgs.model)).toEqual(new Uint8Array([3, 4, 99]));
    expect(new Uint8Array(initArgs.vad!)).toEqual(new Uint8Array([5, 6, 99]));
    expect(initArgs.language).toBe("en");
    expect(messages).toEqual([{ type: "ready", id: 7 }]);
  });

  it("should dispose previous engine when re-initialized", async () => {
    const messages: WorkerOutboundMessage[] = [];
    const firstEngine = createMockEngine();
    const secondEngine = createMockEngine();
    const engineFactory = vi
      .fn<() => TinyAsrEngine>()
      .mockReturnValueOnce(firstEngine)
      .mockReturnValueOnce(secondEngine);

    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory,
      decompress: async (buf) => buf,
    });

    await handler.handleMessage({
      type: "init",
      id: 1,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({
      type: "init",
      id: 2,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });

    expect(firstEngine.dispose).toHaveBeenCalledTimes(1);
    expect(secondEngine.init).toHaveBeenCalledTimes(1);
    expect(messages).toEqual([
      { type: "ready", id: 1 },
      { type: "ready", id: 2 },
    ]);
  });

  it("should dispose partial engine and remain uninitialized on init failure", async () => {
    const messages: WorkerOutboundMessage[] = [];
    const engine = createMockEngine({
      init: vi.fn(async () => {
        throw new Error("corrupt model");
      }),
    });

    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    await handler.handleMessage({
      type: "init",
      id: 10,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({ type: "start", id: 11 });

    expect(engine.dispose).toHaveBeenCalledTimes(1);
    expect(messages).toEqual([
      { type: "error", id: 10, message: "corrupt model" },
      { type: "error", id: 11, message: "TinyASR worker is not initialized." },
    ]);
  });

  it("should stream start -> push (with partial deduplication & empty skip) -> stop", async () => {
    const messages: WorkerOutboundMessage[] = [];
    const pushAudio = vi
      .fn<(chunk: Float32Array) => Promise<string | null>>()
      .mockResolvedValueOnce("hel")
      .mockResolvedValueOnce("hel")
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("hello");

    const engine = createMockEngine({ pushAudio });
    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    await handler.handleMessage({
      type: "init",
      id: 1,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({ type: "start", id: 2 });
    await handler.handleMessage({ type: "push", chunk: new Float32Array(0) });
    await handler.handleMessage({ type: "push", chunk: new Float32Array([0.1]) });
    await handler.handleMessage({ type: "push", chunk: new Float32Array([0.2]) });
    await handler.handleMessage({ type: "push", chunk: new Float32Array([0.3]) });
    await handler.handleMessage({ type: "push", chunk: new Float32Array([0.4]) });
    await handler.handleMessage({ type: "stop", id: 3 });

    expect(pushAudio).toHaveBeenCalledTimes(4);
    expect(messages).toEqual([
      { type: "ready", id: 1 },
      { type: "ack", id: 2 },
      { type: "partial", text: "hel" },
      { type: "partial", text: "hello" },
      {
        type: "final",
        id: 3,
        result: {
          transcript: "hello world",
          segments: [{ text: "hello world", isFinal: true }],
        },
      },
    ]);
  });

  it("should post errors when push or stop are called without an active stream or before init", async () => {
    const messages: WorkerOutboundMessage[] = [];
    const engine = createMockEngine();
    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    await handler.handleMessage({ type: "push", chunk: new Float32Array([0.1]) });
    await handler.handleMessage({ type: "stop", id: 1 });
    await handler.handleMessage({
      type: "init",
      id: 2,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({ type: "push", chunk: new Float32Array([0.1]) });
    await handler.handleMessage({ type: "stop", id: 3 });

    expect(messages).toEqual([
      { type: "error", message: "TinyASR worker is not initialized." },
      { type: "error", id: 1, message: "TinyASR worker is not initialized." },
      { type: "ready", id: 2 },
      { type: "error", message: "TinyASR streaming session is not active." },
      { type: "error", id: 3, message: "TinyASR streaming session is not active." },
    ]);
  });

  it("should serialize concurrent async messages in strict FIFO order", async () => {
    const order: string[] = [];
    const messages: WorkerOutboundMessage[] = [];
    const engine = createMockEngine({
      init: vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
        order.push("init");
      }),
      startStream: vi.fn(async () => {
        order.push("start");
      }),
      pushAudio: vi.fn(async () => {
        order.push("push");
        return "hi";
      }),
      stopStream: vi.fn(async () => {
        order.push("stop");
        return { transcript: "hi", segments: [{ text: "hi", isFinal: true }] };
      }),
    });

    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    await Promise.all([
      handler.handleMessage({
        type: "init",
        id: 1,
        wasm: new ArrayBuffer(4),
        model: new ArrayBuffer(4),
      }),
      handler.handleMessage({ type: "start", id: 2 }),
      handler.handleMessage({ type: "push", chunk: new Float32Array([0.1]) }),
      handler.handleMessage({ type: "stop", id: 3 }),
    ]);

    expect(order).toEqual(["init", "start", "push", "stop"]);
    expect(messages.map((m) => m.type)).toEqual(["ready", "ack", "partial", "final"]);
  });

  it("should handle transcribe requests and propagate transcribe errors with correlated id", async () => {
    const messages: WorkerOutboundMessage[] = [];
    const transcribeBuffer = vi
      .fn<(pcm: Float32Array) => Promise<TranscriptionResult>>()
      .mockResolvedValueOnce({
        transcript: "ok",
        segments: [{ text: "ok", isFinal: true }],
      })
      .mockRejectedValueOnce(new Error("decode crash"));

    const engine = createMockEngine({ transcribeBuffer });
    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    await handler.handleMessage({
      type: "init",
      id: 1,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({ type: "transcribe", id: 2, pcm16k: new Float32Array([0.2]) });
    await handler.handleMessage({ type: "transcribe", id: 3, pcm16k: new Float32Array([0.3]) });

    expect(messages).toEqual([
      { type: "ready", id: 1 },
      {
        type: "final",
        id: 2,
        result: { transcript: "ok", segments: [{ text: "ok", isFinal: true }] },
      },
      { type: "error", id: 3, message: "decode crash" },
    ]);
  });

  it("should dispose idempotently and reject subsequent requests with correlated error ids", async () => {
    const messages: WorkerOutboundMessage[] = [];
    const engine = createMockEngine();
    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => messages.push(msg),
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    await handler.handleMessage({
      type: "init",
      id: 1,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({ type: "dispose" });
    await handler.handleMessage({ type: "dispose" });
    await handler.dispose();

    // Subsequent requests after dispose
    await handler.handleMessage({
      type: "init",
      id: 2,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({ type: "start", id: 3 });
    await handler.handleMessage({ type: "push", chunk: new Float32Array([0.1]) });
    await handler.handleMessage({ type: "stop", id: 4 });
    await handler.handleMessage({ type: "transcribe", id: 5, pcm16k: new Float32Array([0.1]) });

    expect(engine.dispose).toHaveBeenCalledTimes(1);
    expect(messages).toEqual([
      { type: "ready", id: 1 },
      { type: "error", id: 2, message: "TinyASR worker has been disposed." },
      { type: "error", id: 3, message: "TinyASR worker has been disposed." },
      { type: "error", id: 4, message: "TinyASR worker has been disposed." },
      { type: "error", id: 5, message: "TinyASR worker has been disposed." },
    ]);
  });

  it("should not poison the FIFO queue if postMessage throws on an earlier message", async () => {
    const messages: WorkerOutboundMessage[] = [];
    let shouldThrow = true;
    const engine = createMockEngine();
    const handler = createTinyAsrWorkerHandler({
      postMessage: (msg) => {
        if (shouldThrow) {
          shouldThrow = false;
          throw new Error("postMessage failed");
        }
        messages.push(msg);
      },
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    await expect(handler.handleMessage({ type: "start", id: 1 })).rejects.toThrow(
      /postMessage failed/,
    );

    await handler.handleMessage({
      type: "init",
      id: 2,
      wasm: new ArrayBuffer(4),
      model: new ArrayBuffer(4),
    });
    await handler.handleMessage({ type: "start", id: 3 });
    await handler.dispose();

    expect(messages).toEqual([
      { type: "ready", id: 2 },
      { type: "ack", id: 3 },
    ]);
    expect(engine.dispose).toHaveBeenCalledTimes(1);
  });

  describe("integration with createWorkerTinyAsrRuntime", () => {
    function createBridgedWorker(engine: TinyAsrEngine): Worker {
      let terminated = false;
      const mockWorker: Partial<Worker> = {
        onmessage: null,
        onerror: null,
        postMessage: (data: WorkerRequestMessage) => {
          if (terminated) {
            return;
          }
          void handler.handleMessage(data);
        },
        terminate: () => {
          terminated = true;
          void handler.dispose();
        },
      };

      const worker = mockWorker as Worker;
      const handler = createTinyAsrWorkerHandler({
        postMessage: (msg) => {
          if (terminated) {
            return;
          }
          worker.onmessage?.({ data: msg } as MessageEvent<WorkerOutboundMessage>);
        },
        engineFactory: () => engine,
        decompress: async (buf) => buf,
      });

      return worker;
    }

    it("should complete full init -> startStream -> pushAudio -> stopStream -> transcribeBuffer -> dispose flow", async () => {
      const engine = createMockEngine();
      const runtime = createWorkerTinyAsrRuntime({
        workerFactory: () => createBridgedWorker(engine),
      });

      const partials: string[] = [];
      const finals: TranscriptionResult[] = [];

      await runtime.init(
        { wasm: new ArrayBuffer(8), model: new ArrayBuffer(16), language: "en" },
        {
          onPartial: (text) => partials.push(text),
          onFinal: (result) => finals.push(result),
        },
      );

      await runtime.startStream();
      runtime.pushAudio(new Float32Array([0.1, 0.2, 0.3]));
      const streamResult = await runtime.stopStream();
      const bufferResult = await runtime.transcribeBuffer(new Float32Array([0.4, 0.5]));
      await runtime.dispose();

      expect(partials).toEqual(["hello"]);
      expect(streamResult.transcript).toBe("hello world");
      expect(bufferResult.transcript).toBe("transcribed audio");
      expect(finals).toHaveLength(2);
      await vi.waitFor(() => {
        expect(engine.dispose).toHaveBeenCalledTimes(1);
      });
    });

    it("should propagate worker init and transcription errors back to the main-thread runtime", async () => {
      const failingInitEngine = createMockEngine({
        init: vi.fn(async () => {
          throw new Error("bad wasm");
        }),
      });
      const initRuntime = createWorkerTinyAsrRuntime({
        workerFactory: () => createBridgedWorker(failingInitEngine),
      });

      await expect(
        initRuntime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {}),
      ).rejects.toMatchObject({
        code: "ENGINE_INIT_FAILED",
        cause: expect.objectContaining({ message: "bad wasm" }),
      });

      const failingTranscribeEngine = createMockEngine({
        transcribeBuffer: vi.fn(async () => {
          throw new Error("inference failed");
        }),
      });
      const transcribeRuntime = createWorkerTinyAsrRuntime({
        workerFactory: () => createBridgedWorker(failingTranscribeEngine),
      });

      await transcribeRuntime.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }, {});
      await expect(
        transcribeRuntime.transcribeBuffer(new Float32Array([0.1])),
      ).rejects.toMatchObject({
        code: "TRANSCRIPTION_FAILED",
        cause: expect.objectContaining({ message: "inference failed" }),
      });
      await transcribeRuntime.dispose();
    });

    it("should forward typed worker event messages without duplicating partial messages on silent follow-up chunks", async () => {
      const posted: WorkerOutboundMessage[] = [];
      let pushCount = 0;
      const handler = createTinyAsrWorkerHandler({
        postMessage: (msg) => posted.push(msg),
        decompress: async (buf) => buf,
        engineFactory: ({ onEvent }) =>
          createMockEngine({
            pushAudio: vi.fn(() => {
              pushCount += 1;
              if (pushCount === 1) {
                onEvent({ kind: "partial", source: "model", text: "hello" });
                onEvent({
                  kind: "commit",
                  source: "vad",
                  text: "Hello.",
                  segments: [{ text: "Hello.", startMs: 0, endMs: 400, isFinal: true }],
                });
              }
              return "Hello.";
            }),
          }),
      });

      await handler.handleMessage({
        type: "init",
        id: 1,
        wasm: new ArrayBuffer(4),
        model: new ArrayBuffer(4),
      });
      await handler.handleMessage({ type: "start", id: 2 });
      await handler.handleMessage({ type: "push", chunk: new Float32Array([0.1]) });
      // Subsequent silent chunk emits no onEvent, must NOT fall back to legacy partial
      await handler.handleMessage({ type: "push", chunk: new Float32Array([0.0]) });

      const eventMessages = posted.filter((m) => m.type === "event");
      const partialMessages = posted.filter((m) => m.type === "partial");
      expect(eventMessages).toHaveLength(2);
      expect(partialMessages).toHaveLength(0);
      await handler.dispose();
    });

    it("should forward context on start, setContext (active & idle), and transcribe messages", async () => {
      const posted: WorkerOutboundMessage[] = [];
      const setContext = vi.fn(async () => {});
      const engine = createMockEngine({ setContext });
      const handler = createTinyAsrWorkerHandler({
        postMessage: (msg) => posted.push(msg),
        engineFactory: () => engine,
        decompress: async (buf) => buf,
      });

      // setContext before init returns error
      await handler.handleMessage({ type: "setContext", id: 1, context: { title: "Early" } });
      expect(posted[0]).toEqual({
        type: "error",
        id: 1,
        message: "TinyASR worker is not initialized.",
      });

      await handler.handleMessage({
        type: "init",
        id: 2,
        wasm: new ArrayBuffer(4),
        model: new ArrayBuffer(4),
      });

      // setContext while not streaming acks without invoking engine.setContext
      await handler.handleMessage({ type: "setContext", id: 3, context: { title: "Idle" } });
      expect(setContext).not.toHaveBeenCalled();
      expect(posted[2]).toEqual({ type: "ack", id: 3 });

      // start forwards context
      const startCtx = { title: "twoBoots", score: 2.0 };
      await handler.handleMessage({ type: "start", id: 4, context: startCtx });
      expect(engine.startStream).toHaveBeenLastCalledWith(startCtx);
      expect(posted[3]).toEqual({ type: "ack", id: 4 });

      // setContext while streaming forwards to engine.setContext
      const liveCtx = { title: "Cooper", caption: "Live" };
      await handler.handleMessage({ type: "setContext", id: 5, context: liveCtx });
      expect(setContext).toHaveBeenLastCalledWith(liveCtx);
      expect(posted[4]).toEqual({ type: "ack", id: 5 });

      await handler.handleMessage({ type: "setContext", id: 6, context: null });
      expect(setContext).toHaveBeenLastCalledWith(null);
      expect(posted[5]).toEqual({ type: "ack", id: 6 });

      await handler.handleMessage({ type: "stop", id: 7 });

      // transcribe forwards context
      const pcm = new Float32Array([0.1, 0.2]);
      const fileCtx = { title: "Troop", score: 1.5 };
      await handler.handleMessage({ type: "transcribe", id: 8, pcm16k: pcm, context: fileCtx });
      expect(engine.transcribeBuffer).toHaveBeenLastCalledWith(pcm, fileCtx);

      await handler.dispose();
    });
  });
});
