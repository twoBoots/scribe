import { derived, fromStore, get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  MicCaptureController,
  ScribeState,
  TinyAsrRuntime,
  TinyAsrRuntimeCallbacks,
  TranscriptionResult,
} from "../core/index.js";

const { onDestroyMock } = vi.hoisted(() => ({
  onDestroyMock: vi.fn<(fn: () => void) => void>(),
}));

vi.mock("svelte", () => ({
  onDestroy: onDestroyMock,
}));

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
      transcript: "hello svelte",
      segments: [{ text: "hello svelte", isFinal: true }],
    })),
    transcribeBuffer: vi.fn(async () => ({
      transcript: "recorded svelte clip",
      segments: [{ text: "recorded svelte clip", startMs: 0, endMs: 1000, isFinal: true }],
    })),
    dispose: vi.fn(),
    ...overrides,
  };

  return {
    runtime,
    pushedChunks,
    emitPartial: (text: string) => callbacks.onPartial?.(text),
    emitFinal: (result: TranscriptionResult) => callbacks.onFinal?.(result),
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

describe("useScribe", () => {
  afterEach(() => {
    onDestroyMock.mockReset();
  });

  describe("Svelte Readable<ScribeState> store contract", () => {
    it("should invoke subscriber synchronously with the current ScribeState snapshot on subscribe", () => {
      const { runtime } = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => runtime,
      });

      const received: ScribeState[] = [];
      const unsubscribe = scribe.subscribe((state) => {
        received.push(state);
      });

      expect(received).toHaveLength(1);
      expect(received[0]?.status).toBe("idle");
      expect(received[0]?.isReady).toBe(false);
      expect(received[0]?.isListening).toBe(false);
      expect(received[0]?.transcript).toBe("");
      expect(received[0]?.error).toBeNull();

      unsubscribe();
    });

    it("should propagate state transitions to multiple concurrent subscribers and respect unsubscribe", async () => {
      const mockRuntime = createMockRuntime();
      const mockMic = createMockMicCapture();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
        micCaptureFactory: () => mockMic.mic,
      });

      const firstSnapshots: ScribeState[] = [];
      const secondSnapshots: ScribeState[] = [];

      const unsubFirst = scribe.subscribe((s) => firstSnapshots.push(s));
      const unsubSecond = scribe.subscribe((s) => secondSnapshots.push(s));

      await scribe.load();

      expect(firstSnapshots.some((s) => s.status === "loading")).toBe(true);
      expect(firstSnapshots.at(-1)?.status).toBe("ready");
      expect(secondSnapshots.at(-1)?.status).toBe("ready");

      const firstCountBeforeUnsub = firstSnapshots.length;
      unsubFirst();

      await scribe.start();
      mockRuntime.emitPartial("testing");
      await scribe.stop();

      expect(firstSnapshots).toHaveLength(firstCountBeforeUnsub);
      expect(secondSnapshots.some((s) => s.status === "listening")).toBe(true);
      expect(secondSnapshots.some((s) => s.partialTranscript === "testing")).toBe(true);
      expect(secondSnapshots.at(-1)?.transcript).toBe("hello svelte");

      unsubSecond();
    });

    it("should receive synchronous transitions triggered during initial subscribe emission", async () => {
      const { runtime } = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => runtime,
      });

      const statuses: ScribeState["status"][] = [];
      let loadPromise: Promise<void> | undefined;
      const unsubscribe = scribe.subscribe((state) => {
        statuses.push(state.status);
        if (state.status === "idle") {
          loadPromise = scribe.load();
        }
      });

      await loadPromise;
      expect(statuses[0]).toBe("idle");
      expect(statuses).toContain("loading");
      expect(statuses.at(-1)).toBe("ready");

      unsubscribe();
    });

    it("should unsubscribe and not leak listener when initial subscribe callback throws", async () => {
      const { runtime } = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => runtime,
      });

      const throwingSubscriber = vi.fn(() => {
        throw new Error("initial render failed");
      });

      expect(() => scribe.subscribe(throwingSubscriber)).toThrow("initial render failed");
      expect(throwingSubscriber).toHaveBeenCalledTimes(1);

      await scribe.load();
      expect(throwingSubscriber).toHaveBeenCalledTimes(1);
    });

    it("should interoperate with svelte/store get, derived, and Svelte 5 fromStore", async () => {
      const { runtime } = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => runtime,
      });

      expect("set" in scribe).toBe(false);
      expect(get(scribe).status).toBe("idle");

      const statusStore = derived(scribe, ($s) => $s.status);
      const observedStatuses: ScribeState["status"][] = [];
      const unsubscribeDerived = statusStore.subscribe((status) => {
        observedStatuses.push(status);
      });

      const runesView = fromStore(scribe);
      expect(runesView.current.status).toBe("idle");

      await scribe.load();
      expect(get(scribe).status).toBe("ready");
      expect(runesView.current.status).toBe("ready");
      expect(observedStatuses).toContain("loading");
      expect(observedStatuses.at(-1)).toBe("ready");

      unsubscribeDerived();
      await scribe.destroy();
    });
  });

  describe("bound lifecycle methods", () => {
    it("should delegate load, start, stop, transcribe, reset, and destroy even when destructured", async () => {
      const mockRuntime = createMockRuntime();
      const mockMic = createMockMicCapture();
      const fetcher = createOkFetcher();
      const audioDecoder = vi.fn(async () => new Float32Array([0.1, 0.2, 0.3]));

      const { subscribe, load, start, stop, transcribe, reset, destroy } = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher,
        runtimeFactory: () => mockRuntime.runtime,
        micCaptureFactory: () => mockMic.mic,
        audioDecoder,
      });

      let latest: ScribeState | undefined;
      const unsubscribe = subscribe((s) => {
        latest = s;
      });

      await load();
      expect(latest?.status).toBe("ready");
      expect(fetcher).toHaveBeenCalledTimes(2);

      await start();
      expect(latest?.status).toBe("listening");
      const chunk = new Float32Array([0.5, -0.5]);
      mockMic.emitChunk(chunk);
      expect(mockRuntime.pushedChunks).toHaveLength(1);

      const liveResult = await stop();
      expect(liveResult.transcript).toBe("hello svelte");
      expect(latest?.transcript).toBe("hello svelte");

      const clipResult = await transcribe(new Float32Array([0.25, -0.25]));
      expect(clipResult.transcript).toBe("recorded svelte clip");
      expect(latest?.transcript).toBe("recorded svelte clip");

      reset();
      expect(latest?.transcript).toBe("");
      expect(latest?.partialTranscript).toBe("");
      expect(latest?.segments).toEqual([]);

      await destroy();
      expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
      await expect(start()).rejects.toMatchObject({
        name: "ScribeError",
        code: "INVALID_STATE",
      });

      unsubscribe();
    });

    it("should forward AbortSignal passed to load(signal)", async () => {
      const { runtime } = createMockRuntime();
      const abortController = new AbortController();
      abortController.abort();

      const fetcher = createOkFetcher();

      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher,
        runtimeFactory: () => runtime,
      });

      await expect(scribe.load(abortController.signal)).rejects.toMatchObject({
        name: "ScribeError",
      });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it("should delegate bound setContext and forward context options on start and transcribe", async () => {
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

      const startCtx = { title: "SvelteBias", score: 2.0 };
      await start({ context: startCtx });
      expect(mockRuntime.runtime.startStream).toHaveBeenLastCalledWith(startCtx);

      const liveCtx = { title: "LiveSvelte", caption: "Updated" };
      await setContext(liveCtx);
      expect(setContextSpy).toHaveBeenLastCalledWith(liveCtx);

      await setContext(null);
      expect(setContextSpy).toHaveBeenLastCalledWith(null);

      await stop();

      const pcm = new Float32Array([0.1, -0.1]);
      const fileCtx = { title: "FileSvelte", score: 1.9 };
      await transcribe(pcm, { context: fileCtx });
      expect(mockRuntime.runtime.transcribeBuffer).toHaveBeenLastCalledWith(pcm, fileCtx);

      await destroy();
    });
  });

  describe("component lifecycle and teardown", () => {
    it("should register onDestroy cleanup that stops mic capture and disposes runtime on unmount", async () => {
      let destroyCallback: (() => void) | undefined;
      onDestroyMock.mockImplementation((fn) => {
        destroyCallback = fn;
      });

      const mockRuntime = createMockRuntime();
      const mockMic = createMockMicCapture();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
        micCaptureFactory: () => mockMic.mic,
      });

      expect(onDestroyMock).toHaveBeenCalledTimes(1);
      expect(destroyCallback).toBeTypeOf("function");

      await scribe.start();
      destroyCallback?.();

      await vi.waitFor(() => {
        expect(mockMic.mic.stop).toHaveBeenCalledTimes(1);
        expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
      });
    });

    it("should abort an in-flight load when onDestroy executes on unmount", async () => {
      let destroyCallback: (() => void) | undefined;
      onDestroyMock.mockImplementation((fn) => {
        destroyCallback = fn;
      });

      let capturedSignal: AbortSignal | undefined;
      const fetcher = vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            capturedSignal = init?.signal ?? undefined;
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      );

      const { runtime } = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher,
        runtimeFactory: () => runtime,
      });

      const loadPromise = scribe.load();
      await vi.waitFor(() => {
        expect(capturedSignal).toBeDefined();
      });

      destroyCallback?.();

      expect(capturedSignal?.aborted).toBe(true);
      await expect(loadPromise).rejects.toMatchObject({
        name: "ScribeError",
      });
    });

    it("should teardown idempotently when destroy() is called manually before unmount", async () => {
      let destroyCallback: (() => void) | undefined;
      onDestroyMock.mockImplementation((fn) => {
        destroyCallback = fn;
      });

      const mockRuntime = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
      });

      await scribe.load();
      await scribe.destroy();
      expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);

      expect(() => destroyCallback?.()).not.toThrow();
      await Promise.resolve();
      expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
    });

    it("should suppress disposal rejections during onDestroy teardown", async () => {
      let destroyCallback: (() => void) | undefined;
      onDestroyMock.mockImplementation((fn) => {
        destroyCallback = fn;
      });

      const mockRuntime = createMockRuntime({
        dispose: vi.fn(async () => {
          throw new Error("worker teardown failed");
        }),
      });
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
      });

      await scribe.load();
      expect(() => destroyCallback?.()).not.toThrow();

      await vi.waitFor(() => {
        expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    it("should fall back safely when called outside Svelte component initialization", async () => {
      onDestroyMock.mockImplementation(() => {
        throw new Error("Function called outside component initialization");
      });

      const mockRuntime = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
      });

      const states: ScribeState[] = [];
      const unsubscribe = scribe.subscribe((s) => states.push(s));
      expect(states[0]?.status).toBe("idle");

      await scribe.load();
      expect(states.at(-1)?.status).toBe("ready");

      await scribe.destroy();
      expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
      unsubscribe();
    });
  });

  describe("SSR safety", () => {
    it("should initialize in idle state without browser globals and surface typed ScribeError on start()", async () => {
      onDestroyMock.mockImplementation(() => {
        throw new Error("Function called outside component initialization");
      });

      const mockRuntime = createMockRuntime();
      const scribe = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
      });

      const snapshots: ScribeState[] = [];
      const unsubscribe = scribe.subscribe((s) => snapshots.push(s));
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0]?.status).toBe("idle");

      await expect(scribe.start()).rejects.toMatchObject({
        name: "ScribeError",
        code: "UNSUPPORTED_ENVIRONMENT",
      });

      unsubscribe();
    });
  });
});
