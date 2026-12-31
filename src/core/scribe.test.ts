import { describe, expect, it, vi } from "vitest";
import { ScribeError, createPermissionDeniedError } from "./errors.js";
import { createScribe } from "./scribe.js";
import type {
  MicCaptureController,
  ScribeState,
  TinyAsrRuntime,
  TinyAsrRuntimeCallbacks,
  TranscriptionResult,
} from "./types.js";

function createMockRuntime(overrides: Partial<TinyAsrRuntime> = {}) {
  let callbacks: TinyAsrRuntimeCallbacks = {};
  const pushedChunks: Float32Array[] = [];

  const runtime: TinyAsrRuntime = {
    init: vi.fn(async (_params, cb) => {
      callbacks = cb;
    }),
    startStream: vi.fn(async () => {}),
    pushAudio: vi.fn((chunk) => {
      pushedChunks.push(chunk);
    }),
    stopStream: vi.fn(async () => ({
      transcript: "hello world",
      segments: [{ text: "hello world", isFinal: true }],
    })),
    transcribeBuffer: vi.fn(async () => ({
      transcript: "recorded clip",
      segments: [{ text: "recorded clip", startMs: 0, endMs: 1000, isFinal: true }],
    })),
    dispose: vi.fn(),
    ...overrides,
  };

  return {
    runtime,
    pushedChunks,
    emitPartial: (text: string) => callbacks.onPartial?.(text),
    emitFinal: (result: TranscriptionResult) => callbacks.onFinal?.(result),
    emitEvent: (event: Parameters<NonNullable<TinyAsrRuntimeCallbacks["onEvent"]>>[0]) =>
      callbacks.onEvent?.(event),
    emitError: (err: Error) => callbacks.onError?.(err),
  };
}

function createMockMicCapture() {
  let chunkHandler: ((chunk: Float32Array) => void) | null = null;
  const mic: MicCaptureController = {
    start: vi.fn(async (onChunk) => {
      chunkHandler = onChunk;
    }),
    stop: vi.fn(async () => {
      chunkHandler = null;
    }),
  };

  return {
    mic,
    emitChunk: (chunk: Float32Array) => chunkHandler?.(chunk),
  };
}

function createOkFetcher() {
  return vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
}

describe("createScribe", () => {
  it("should start in idle state, load assets with progress, and deduplicate concurrent load() calls", async () => {
    const { runtime } = createMockRuntime();
    const fetcher = createOkFetcher();
    const states: ScribeState[] = [];

    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher,
      runtimeFactory: () => runtime,
    });

    expect(scribe.getState().status).toBe("idle");
    const unsubscribe = scribe.subscribe((state) => states.push(state));

    // Concurrent loads should deduplicate
    await Promise.all([scribe.load(), scribe.load()]);

    expect(fetcher).toHaveBeenCalledTimes(2); // 1 wasm + 1 model, not 4
    expect(runtime.init).toHaveBeenCalledTimes(1);
    expect(scribe.getState().status).toBe("ready");
    expect(scribe.getState().isReady).toBe(true);
    expect(states.some((s) => s.status === "loading")).toBe(true);

    // Calling load() again when already ready is idempotent
    await scribe.load();
    expect(runtime.init).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("should transition to error state with ASSET_LOAD_FAILED when asset fetch fails", async () => {
    const { runtime } = createMockRuntime();
    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/missing.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: vi.fn(async () => new Response("Not Found", { status: 404 })),
      runtimeFactory: () => runtime,
    });

    await expect(scribe.load()).rejects.toMatchObject({
      name: "ScribeError",
      code: "ASSET_LOAD_FAILED",
    });
    expect(scribe.getState().status).toBe("error");
    expect(scribe.getState().error?.code).toBe("ASSET_LOAD_FAILED");
  });

  it("should auto-load on start(), stream mic audio chunks, update partial/final transcripts, and stop cleanly", async () => {
    const mockRuntime = createMockRuntime();
    const mockMic = createMockMicCapture();

    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => mockMic.mic,
    });

    await scribe.start();
    expect(scribe.getState().status).toBe("listening");
    expect(scribe.getState().isListening).toBe(true);

    const chunk = new Float32Array([0.1, 0.2]);
    mockMic.emitChunk(chunk);
    expect(mockRuntime.pushedChunks).toEqual([chunk]);

    mockRuntime.emitPartial("hel");
    expect(scribe.getState().partialTranscript).toBe("hel");

    const finalResult = await scribe.stop();
    expect(finalResult.transcript).toBe("hello world");
    expect(scribe.getState().status).toBe("ready");
    expect(scribe.getState().isListening).toBe(false);
    expect(scribe.getState().partialTranscript).toBe("");
    expect(scribe.getState().transcript).toBe("hello world");
    expect(scribe.getState().segments).toEqual([{ text: "hello world", isFinal: true }]);
    expect(mockMic.mic.stop).toHaveBeenCalledTimes(1);
  });

  it("should surface PERMISSION_DENIED error and keep mic clean when permission is denied", async () => {
    const mockRuntime = createMockRuntime();
    const deniedMic: MicCaptureController = {
      start: vi.fn(async () => {
        throw createPermissionDeniedError();
      }),
      stop: vi.fn(async () => {}),
    };

    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => deniedMic,
    });

    await expect(scribe.start()).rejects.toMatchObject({
      name: "ScribeError",
      code: "PERMISSION_DENIED",
    });
    expect(scribe.getState().status).toBe("error");
    expect(scribe.getState().error?.code).toBe("PERMISSION_DENIED");
    expect(deniedMic.stop).toHaveBeenCalledTimes(1);
  });

  it("should auto-load and transcribe audio buffer/file via transcribe()", async () => {
    const mockRuntime = createMockRuntime();
    const statuses: string[] = [];

    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      audioDecoder: vi.fn(async () => new Float32Array([0.5, -0.5])),
    });

    scribe.subscribe((s) => statuses.push(s.status));

    const result = await scribe.transcribe(new ArrayBuffer(16));
    expect(result.transcript).toBe("recorded clip");
    expect(statuses).toContain("transcribing");
    expect(scribe.getState().status).toBe("ready");
    expect(scribe.getState().transcript).toBe("recorded clip");
    expect(scribe.getState().segments).toHaveLength(1);
  });

  it("should reset transcript and error state while keeping loaded model ready", async () => {
    const mockRuntime = createMockRuntime();
    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
    });

    await scribe.transcribe(new Float32Array([0.1, 0.2]));
    expect(scribe.getState().transcript).toBe("recorded clip");

    scribe.reset();
    expect(scribe.getState().transcript).toBe("");
    expect(scribe.getState().partialTranscript).toBe("");
    expect(scribe.getState().segments).toEqual([]);
    expect(scribe.getState().error).toBeNull();
    expect(scribe.getState().status).toBe("ready");
  });

  it("should stop active capture, dispose runtime, and reject subsequent calls after destroy()", async () => {
    const mockRuntime = createMockRuntime();
    const mockMic = createMockMicCapture();

    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => mockMic.mic,
    });

    await scribe.start();
    await scribe.destroy();

    expect(mockMic.mic.stop).toHaveBeenCalledTimes(1);
    expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);

    await expect(scribe.load()).rejects.toBeInstanceOf(ScribeError);
    await expect(scribe.start()).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(scribe.stop()).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(scribe.transcribe(new Float32Array([0]))).rejects.toMatchObject({
      code: "INVALID_STATE",
    });
  });

  it("should dispose runtime if destroy() is called while runtime.init() is still pending", async () => {
    let resolveInitStarted!: () => void;
    const initStarted = new Promise<void>((resolve) => {
      resolveInitStarted = resolve;
    });
    let resolveInit!: () => void;
    const initPromise = new Promise<void>((resolve) => {
      resolveInit = resolve;
    });
    const mockRuntime = createMockRuntime({
      init: vi.fn(() => {
        resolveInitStarted();
        return initPromise;
      }),
    });

    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
    });

    const loadCall = scribe.load();
    await initStarted;
    const destroyCall = scribe.destroy();
    resolveInit();

    await expect(loadCall).rejects.toMatchObject({ code: "INVALID_STATE" });
    await destroyCall;
    expect(mockRuntime.runtime.dispose).toHaveBeenCalled();
  });

  it("should not call runtime.startStream() when mic permission is denied and should reject transcribe() while listening", async () => {
    const mockRuntime = createMockRuntime();
    const deniedMic: MicCaptureController = {
      start: vi.fn(async () => {
        throw createPermissionDeniedError();
      }),
      stop: vi.fn(async () => {}),
    };

    const scribe1 = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => deniedMic,
    });

    await expect(scribe1.start()).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    expect(mockRuntime.runtime.startStream).not.toHaveBeenCalled();

    const mockRuntime2 = createMockRuntime();
    const mockMic2 = createMockMicCapture();
    const scribe2 = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime2.runtime,
      micCaptureFactory: () => mockMic2.mic,
    });

    await scribe2.start();
    await expect(scribe2.transcribe(new Float32Array([0.1]))).rejects.toMatchObject({
      code: "INVALID_STATE",
    });

    // reset() while listening preserves listening status
    scribe2.reset();
    expect(scribe2.getState().status).toBe("listening");
    await scribe2.destroy();
  });

  it("should record typed partial, commit, replace, and final events incrementally and clear events on reset()", async () => {
    const mockRuntime = createMockRuntime();
    const mockMic = createMockMicCapture();
    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => mockMic.mic,
    });

    expect(scribe.getState().events).toEqual([]);

    await scribe.start();

    mockRuntime.emitEvent({ kind: "partial", source: "model", text: "Testing long" });
    expect(scribe.getState().partialTranscript).toBe("Testing long");
    expect(scribe.getState().events).toHaveLength(1);
    expect(scribe.getState().events[0]).toMatchObject({
      id: 1,
      kind: "partial",
      source: "model",
      text: "Testing long",
    });
    expect(typeof scribe.getState().events[0]?.timestampMs).toBe("number");

    mockRuntime.emitEvent({
      kind: "commit",
      source: "vad",
      text: "Testing long listen.",
      segments: [{ text: "Testing long listen.", startMs: 0, endMs: 800, isFinal: true }],
    });
    expect(scribe.getState().partialTranscript).toBe("");
    expect(scribe.getState().transcript).toBe("Testing long listen.");
    expect(scribe.getState().segments).toEqual([
      { text: "Testing long listen.", startMs: 0, endMs: 800, isFinal: true },
    ]);
    expect(scribe.getState().events).toHaveLength(2);
    expect(scribe.getState().events[1]?.id).toBe(2);

    mockRuntime.emitEvent({
      kind: "commit",
      source: "vad",
      text: "Second sentence.",
      segments: [{ text: "Second sentence.", startMs: 900, endMs: 1600, isFinal: true }],
    });
    expect(scribe.getState().transcript).toBe("Testing long listen. Second sentence.");
    expect(scribe.getState().segments).toHaveLength(2);

    mockRuntime.emitEvent({
      kind: "replace",
      source: "model",
      text: "Testing long listen, second sentence.",
      segments: [
        { text: "Testing long listen, second sentence.", startMs: 0, endMs: 1600, isFinal: true },
      ],
    });
    expect(scribe.getState().partialTranscript).toBe("");
    expect(scribe.getState().transcript).toBe("Testing long listen, second sentence.");
    expect(scribe.getState().segments).toEqual([
      { text: "Testing long listen, second sentence.", startMs: 0, endMs: 1600, isFinal: true },
    ]);
    expect(scribe.getState().events).toHaveLength(4);
    expect(scribe.getState().events[3]).toMatchObject({
      id: 4,
      kind: "replace",
      source: "model",
    });

    await scribe.stop();
    expect(scribe.getState().events).toHaveLength(5);
    expect(scribe.getState().events[4]).toMatchObject({
      id: 5,
      kind: "final",
      source: "model",
      text: "hello world",
    });

    scribe.reset();
    expect(scribe.getState().events).toEqual([]);
    await scribe.destroy();
  });

  it("should forward options.context, per-call context overrides, and live setContext updates", async () => {
    const setContextSpy = vi.fn(async () => {});
    const mockRuntime = createMockRuntime({ setContext: setContextSpy });
    const mockMic = createMockMicCapture();
    const initialContext = { title: "twoBoots", description: "TinyASR", score: 2.0 };

    const scribe = createScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      context: initialContext,
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => mockMic.mic,
    });

    // start() forwards options.context
    await scribe.start();
    expect(mockRuntime.runtime.startStream).toHaveBeenLastCalledWith(initialContext);

    // Live setContext() while listening forwards immediately without restarting mic capture
    const liveContext = { title: "Cooper", caption: "Live update" };
    await scribe.setContext(liveContext);
    expect(setContextSpy).toHaveBeenLastCalledWith(liveContext);
    expect(mockMic.mic.start).toHaveBeenCalledTimes(1);

    // Clearing context while listening forwards null
    await scribe.setContext(null);
    expect(setContextSpy).toHaveBeenLastCalledWith(null);

    await scribe.stop();

    // setContext() when ready (not listening) stores context for subsequent calls without calling runtime.setContext
    setContextSpy.mockClear();
    const storedContext = { title: "Scribe", score: 1.75 };
    await scribe.setContext(storedContext);
    expect(setContextSpy).not.toHaveBeenCalled();

    // start() uses stored active context
    await scribe.start();
    expect(mockRuntime.runtime.startStream).toHaveBeenLastCalledWith(storedContext);
    await scribe.stop();

    // start({ context }) overrides stored context (including explicit null)
    const startOverride = { title: "OverrideStart" };
    await scribe.start({ context: startOverride });
    expect(mockRuntime.runtime.startStream).toHaveBeenLastCalledWith(startOverride);
    await scribe.stop();

    await scribe.start({ context: null });
    expect(mockRuntime.runtime.startStream).toHaveBeenLastCalledWith(null);
    await scribe.stop();

    // transcribe() uses stored context, and transcribe(audio, { context }) overrides it
    const pcm = new Float32Array([0.1, 0.2]);
    await scribe.transcribe(pcm);
    expect(mockRuntime.runtime.transcribeBuffer).toHaveBeenLastCalledWith(pcm, storedContext);

    const fileOverride = { title: "FileBias", score: 2.5 };
    await scribe.transcribe(pcm, { context: fileOverride });
    expect(mockRuntime.runtime.transcribeBuffer).toHaveBeenLastCalledWith(pcm, fileOverride);

    await scribe.transcribe(pcm, { context: null });
    expect(mockRuntime.runtime.transcribeBuffer).toHaveBeenLastCalledWith(pcm, null);

    // setContext() rejects with INVALID_STATE after destroy()
    await scribe.destroy();
    await expect(scribe.setContext({ title: "Nope" })).rejects.toMatchObject({
      name: "ScribeError",
      code: "INVALID_STATE",
    });
  });
});
