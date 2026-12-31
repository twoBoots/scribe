import { describe, expect, it, vi } from "vitest";
import { effectScope, isReadonly, nextTick, watch, type Ref } from "vue";
import { createPermissionDeniedError, ScribeError } from "../core/errors.js";
import type {
  DownloadProgress,
  MicCaptureController,
  ScribeStatus,
  TinyAsrRuntime,
  TinyAsrRuntimeCallbacks,
  TranscriptionResult,
} from "../core/types.js";
import { useScribe } from "./use-scribe.js";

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
      transcript: "hello vue",
      segments: [{ text: "hello vue", startMs: 0, endMs: 800, isFinal: true }],
    })),
    transcribeBuffer: vi.fn(async () => ({
      transcript: "buffered clip",
      segments: [{ text: "buffered clip", startMs: 0, endMs: 1200, isFinal: true }],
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
  return vi.fn(
    async () =>
      new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "content-length": "4" },
      }),
  );
}

describe("useScribe", () => {
  it("should initialize read-only reactive refs from initial controller state", () => {
    const { runtime } = createMockRuntime();
    const scribe = useScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => runtime,
    });

    expect(scribe.status.value).toBe("idle");
    expect(scribe.isReady.value).toBe(false);
    expect(scribe.isListening.value).toBe(false);
    expect(scribe.isLoading.value).toBe(false);
    expect(scribe.progress.value).toBeNull();
    expect(scribe.partialTranscript.value).toBe("");
    expect(scribe.transcript.value).toBe("");
    expect(scribe.segments.value).toEqual([]);
    expect(scribe.events.value).toEqual([]);
    expect(scribe.error.value).toBeNull();

    expect(isReadonly(scribe.status)).toBe(true);
    expect(isReadonly(scribe.isReady)).toBe(true);
    expect(isReadonly(scribe.isListening)).toBe(true);
    expect(isReadonly(scribe.isLoading)).toBe(true);
    expect(isReadonly(scribe.progress)).toBe(true);
    expect(isReadonly(scribe.partialTranscript)).toBe(true);
    expect(isReadonly(scribe.transcript)).toBe(true);
    expect(isReadonly(scribe.segments)).toBe(true);
    expect(isReadonly(scribe.events)).toBe(true);
    expect(isReadonly(scribe.error)).toBe(true);

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      (scribe.status as unknown as Ref<ScribeStatus>).value = "ready";
      expect(scribe.status.value).toBe("idle");
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("should reactively update refs and trigger Vue watchers across load, start, stop, transcribe, reset, and error", async () => {
    const mockRuntime = createMockRuntime();
    const mockMic = createMockMicCapture();
    const observedStatuses: ScribeStatus[] = [];
    const observedProgress: Array<DownloadProgress | null> = [];

    const scribe = useScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => mockMic.mic,
      audioDecoder: vi.fn(async () => new Float32Array([0.25, -0.25])),
    });

    const stopStatusWatch = watch(
      scribe.status,
      (next) => {
        observedStatuses.push(next);
      },
      { flush: "sync" },
    );
    const stopProgressWatch = watch(
      scribe.progress,
      (next) => {
        observedProgress.push(next);
      },
      { flush: "sync" },
    );

    await scribe.load();
    await nextTick();
    expect(scribe.status.value).toBe("ready");
    expect(scribe.isReady.value).toBe(true);
    expect(scribe.isLoading.value).toBe(false);
    expect(observedStatuses).toContain("loading");
    expect(observedStatuses).toContain("ready");
    expect(observedProgress.some((p) => p !== null && p.loaded > 0)).toBe(true);

    await scribe.start();
    expect(scribe.status.value).toBe("listening");
    expect(scribe.isListening.value).toBe(true);

    mockRuntime.emitPartial("hel");
    expect(scribe.partialTranscript.value).toBe("hel");

    mockRuntime.emitEvent({
      kind: "commit",
      source: "vad",
      text: "hello vue commit",
      segments: [{ text: "hello vue commit", startMs: 0, endMs: 300, isFinal: true }],
    });
    expect(scribe.events.value).toHaveLength(1);
    expect(scribe.events.value[0]).toMatchObject({
      kind: "commit",
      source: "vad",
      text: "hello vue commit",
    });

    mockRuntime.emitFinal({
      transcript: "hello partial final",
      segments: [{ text: "hello partial final", startMs: 0, endMs: 400, isFinal: true }],
    });
    expect(scribe.partialTranscript.value).toBe("");
    expect(scribe.transcript.value).toBe("hello partial final");
    expect(scribe.segments.value).toEqual([
      { text: "hello partial final", startMs: 0, endMs: 400, isFinal: true },
    ]);

    const stopResult = await scribe.stop();
    expect(stopResult.transcript).toBe("hello vue");
    expect(scribe.status.value).toBe("ready");
    expect(scribe.isListening.value).toBe(false);
    expect(scribe.partialTranscript.value).toBe("");
    expect(scribe.transcript.value).toBe("hello vue");
    expect(scribe.segments.value).toEqual([
      { text: "hello vue", startMs: 0, endMs: 800, isFinal: true },
    ]);

    const transcribeResult = await scribe.transcribe(new ArrayBuffer(8));
    expect(transcribeResult.transcript).toBe("buffered clip");
    expect(observedStatuses).toContain("transcribing");
    expect(scribe.status.value).toBe("ready");
    expect(scribe.transcript.value).toBe("buffered clip");

    scribe.reset();
    expect(scribe.transcript.value).toBe("");
    expect(scribe.partialTranscript.value).toBe("");
    expect(scribe.segments.value).toEqual([]);
    expect(scribe.events.value).toEqual([]);
    expect(scribe.error.value).toBeNull();
    expect(scribe.status.value).toBe("ready");

    mockRuntime.emitError(new Error("worker failure"));
    expect(scribe.status.value).toBe("error");
    expect(scribe.error.value?.code).toBe("TRANSCRIPTION_FAILED");

    stopStatusWatch();
    stopProgressWatch();
    await scribe.destroy();
  });

  it("should delegate destructured lifecycle methods directly to the controller with identical semantics", async () => {
    const mockRuntime = createMockRuntime();
    const deniedMic: MicCaptureController = {
      start: vi.fn(async () => {
        throw createPermissionDeniedError();
      }),
      stop: vi.fn(async () => {}),
    };

    const { load, start, stop, transcribe, reset, destroy, status, transcript, error } = useScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => deniedMic,
      audioDecoder: vi.fn(async () => new Float32Array([0.1, 0.2])),
    });

    const abortController = new AbortController();
    await load(abortController.signal);
    expect(status.value).toBe("ready");

    const stoppedResult = await stop();
    expect(stoppedResult.transcript).toBe("hello vue");

    await expect(start()).rejects.toMatchObject({
      name: "ScribeError",
      code: "PERMISSION_DENIED",
    });
    expect(status.value).toBe("error");
    expect(error.value?.code).toBe("PERMISSION_DENIED");

    reset();
    expect(status.value).toBe("ready");
    expect(error.value).toBeNull();

    const result = await transcribe(new Float32Array([0.1]));
    expect(result.transcript).toBe("buffered clip");
    expect(transcript.value).toBe("buffered clip");

    await destroy();
    expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
  });

  it("should automatically unsubscribe and destroy controller when owning effectScope is disposed", async () => {
    const mockRuntime = createMockRuntime();
    const mockMic = createMockMicCapture();
    const scope = effectScope();

    const scribe = scope.run(() =>
      useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
        micCaptureFactory: () => mockMic.mic,
      }),
    );

    if (!scribe) {
      throw new Error("Expected useScribe to return an instance inside effectScope");
    }

    await scribe.start();
    expect(scribe.isListening.value).toBe(true);

    scope.stop();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockMic.mic.stop).toHaveBeenCalledTimes(1);
    expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);

    mockRuntime.emitPartial("after dispose");
    expect(scribe.partialTranscript.value).toBe("");
  });

  it("should succeed outside an active effectScope without Vue warnings and allow idempotent manual destroy()", async () => {
    const mockRuntime = createMockRuntime();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
      });

      expect(warnSpy).not.toHaveBeenCalled();

      await scribe.load();
      await scribe.destroy();
      await expect(scribe.destroy()).resolves.toBeUndefined();
      expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("should initialize safely in Node/SSR and surface UNSUPPORTED_ENVIRONMENT on browser-only start()", async () => {
    const scribe = useScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
    });

    expect(scribe.status.value).toBe("idle");
    expect(scribe.error.value).toBeNull();

    await expect(scribe.start()).rejects.toSatisfy(
      (err: unknown) => err instanceof ScribeError && err.code === "UNSUPPORTED_ENVIRONMENT",
    );
    expect(scribe.status.value).toBe("error");
    expect(scribe.error.value?.code).toBe("UNSUPPORTED_ENVIRONMENT");

    await scribe.destroy();
  });

  it("should resolve subsequent destroy() calls cleanly as a no-op even if the first destroy() rejected", async () => {
    const failingRuntime = createMockRuntime({
      dispose: vi.fn(async () => {
        throw new Error("dispose failed");
      }),
    });

    const scribe = useScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => failingRuntime.runtime,
    });

    await scribe.load();
    await expect(scribe.destroy()).rejects.toThrow("dispose failed");
    await expect(scribe.destroy()).resolves.toBeUndefined();
    expect(failingRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
  });

  it("should abort in-flight load() and clean up when owning effectScope is disposed", async () => {
    let capturedSignal: AbortSignal | undefined;
    const pendingFetcher = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          capturedSignal = init?.signal ?? undefined;
          capturedSignal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const scope = effectScope();
    const scribe = scope.run(() =>
      useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: pendingFetcher,
      }),
    );

    if (!scribe) {
      throw new Error("Expected useScribe to return an instance inside effectScope");
    }

    const loadPromise = scribe.load();
    scope.stop();

    await expect(loadPromise).rejects.toBeInstanceOf(ScribeError);
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("should expose bound setContext and forward context options on start and transcribe", async () => {
    const setContextSpy = vi.fn(async () => {});
    const mockRuntime = createMockRuntime({ setContext: setContextSpy });
    const mockMic = createMockMicCapture();

    const { start, stop, transcribe, setContext, destroy } = useScribe({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      context: { title: "twoBoots" },
      cache: false,
      fetcher: createOkFetcher(),
      runtimeFactory: () => mockRuntime.runtime,
      micCaptureFactory: () => mockMic.mic,
    });

    const startCtx = { title: "VueBias", score: 2.0 };
    await start({ context: startCtx });
    expect(mockRuntime.runtime.startStream).toHaveBeenLastCalledWith(startCtx);

    const liveCtx = { title: "LiveVue", caption: "Updated" };
    await setContext(liveCtx);
    expect(setContextSpy).toHaveBeenLastCalledWith(liveCtx);

    await setContext(null);
    expect(setContextSpy).toHaveBeenLastCalledWith(null);

    await stop();

    const pcm = new Float32Array([0.1, -0.1]);
    const fileCtx = { title: "FileVue", score: 1.75 };
    await transcribe(pcm, { context: fileCtx });
    expect(mockRuntime.runtime.transcribeBuffer).toHaveBeenLastCalledWith(pcm, fileCtx);

    await destroy();
  });
});
