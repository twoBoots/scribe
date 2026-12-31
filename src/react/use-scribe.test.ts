// @vitest-environment happy-dom
import { StrictMode, act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScribeError } from "../core/errors.js";
import type {
  MicCaptureController,
  ScribeOptions,
  TinyAsrRuntime,
  TinyAsrRuntimeCallbacks,
  TranscriptionResult,
} from "../core/types.js";
import { useScribe } from "./use-scribe.js";
import type { UseScribeReturn } from "./use-scribe.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function createMockRuntime(overrides: Partial<TinyAsrRuntime> = {}) {
  let callbacks: TinyAsrRuntimeCallbacks = {};

  const runtime: TinyAsrRuntime = {
    init: vi.fn(async (_params, cb) => {
      callbacks = cb;
    }),
    startStream: vi.fn(async () => {}),
    pushAudio: vi.fn(),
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
    emitPartial: (text: string) => callbacks.onPartial?.(text),
    emitFinal: (result: TranscriptionResult) => callbacks.onFinal?.(result),
    emitError: (err: Error) => callbacks.onError?.(err),
  };
}

function createMockMicCapture() {
  const mic: MicCaptureController = {
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
  };
  return { mic };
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
  let container: HTMLDivElement;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  });

  it("should return initial idle flat state and action methods on first render", () => {
    const { runtime } = createMockRuntime();
    let latest!: UseScribeReturn;

    function TestComponent() {
      latest = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => runtime,
      });
      return createElement("div", null, latest.status);
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(TestComponent));
    });

    expect(latest.status).toBe("idle");
    expect(latest.isReady).toBe(false);
    expect(latest.isListening).toBe(false);
    expect(latest.isLoading).toBe(false);
    expect(latest.progress).toBeNull();
    expect(latest.partialTranscript).toBe("");
    expect(latest.transcript).toBe("");
    expect(latest.segments).toEqual([]);
    expect(latest.error).toBeNull();
    expect(typeof latest.load).toBe("function");
    expect(typeof latest.start).toBe("function");
    expect(typeof latest.stop).toBe("function");
    expect(typeof latest.transcribe).toBe("function");
    expect(typeof latest.reset).toBe("function");
    expect(typeof latest.destroy).toBe("function");

    act(() => {
      root.unmount();
    });
  });

  it("should re-render with updated flat state across load, start, partial, stop, transcribe, error, and reset", async () => {
    const mockRuntime = createMockRuntime();
    const mockMic = createMockMicCapture();
    const observedStatuses: string[] = [];
    let latest!: UseScribeReturn;

    function TestComponent() {
      latest = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
        micCaptureFactory: () => mockMic.mic,
      });
      observedStatuses.push(latest.status);
      return createElement(
        "div",
        null,
        `${latest.status}:${latest.partialTranscript}:${latest.transcript}`,
      );
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(TestComponent));
    });

    await act(async () => {
      await latest.load();
    });
    expect(latest.status).toBe("ready");
    expect(latest.isReady).toBe(true);
    expect(latest.progress).not.toBeNull();
    expect(observedStatuses).toContain("loading");

    await act(async () => {
      await latest.start();
    });
    expect(latest.status).toBe("listening");
    expect(latest.isListening).toBe(true);

    act(() => {
      mockRuntime.emitPartial("hel");
    });
    expect(latest.partialTranscript).toBe("hel");

    await act(async () => {
      const result = await latest.stop();
      expect(result.transcript).toBe("hello world");
    });
    expect(latest.status).toBe("ready");
    expect(latest.isListening).toBe(false);
    expect(latest.partialTranscript).toBe("");
    expect(latest.transcript).toBe("hello world");
    expect(latest.segments).toEqual([{ text: "hello world", isFinal: true }]);

    await act(async () => {
      const result = await latest.transcribe(new Float32Array([0.1, -0.1]));
      expect(result.transcript).toBe("recorded clip");
    });
    expect(latest.transcript).toBe("recorded clip");
    expect(latest.segments).toHaveLength(1);

    act(() => {
      mockRuntime.emitError(new Error("runtime failure"));
    });
    expect(latest.status).toBe("error");
    expect(latest.error?.code).toBe("TRANSCRIPTION_FAILED");

    act(() => {
      latest.reset();
    });
    expect(latest.status).toBe("ready");
    expect(latest.isReady).toBe(true);
    expect(latest.partialTranscript).toBe("");
    expect(latest.transcript).toBe("");
    expect(latest.segments).toEqual([]);
    expect(latest.error).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("should preserve referential stability (===) of all action callbacks across state and parent re-renders", async () => {
    const mockRuntime = createMockRuntime();
    const snapshots: UseScribeReturn[] = [];

    function TestComponent({ tick }: { tick: number }) {
      const options: ScribeOptions = {
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
      };
      const scribe = useScribe(options);
      snapshots.push(scribe);
      return createElement("div", null, `${tick}:${scribe.status}`);
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(TestComponent, { tick: 1 }));
    });

    // Parent-driven re-render
    act(() => {
      root.render(createElement(TestComponent, { tick: 2 }));
    });

    // State-driven re-render
    const first = snapshots[0]!;
    await act(async () => {
      await first.load();
    });

    expect(snapshots.length).toBeGreaterThanOrEqual(3);
    for (const snap of snapshots.slice(1)) {
      expect(snap.load).toBe(first.load);
      expect(snap.start).toBe(first.start);
      expect(snap.stop).toBe(first.stop);
      expect(snap.transcribe).toBe(first.transcribe);
      expect(snap.setContext).toBe(first.setContext);
      expect(snap.reset).toBe(first.reset);
      expect(snap.destroy).toBe(first.destroy);
    }

    act(() => {
      root.unmount();
    });
  });

  it("should automatically destroy the active controller on component unmount", async () => {
    const mockRuntime = createMockRuntime();
    const mockMic = createMockMicCapture();
    let latest!: UseScribeReturn;

    function TestComponent() {
      latest = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
        micCaptureFactory: () => mockMic.mic,
      });
      return createElement("div", null, latest.status);
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(TestComponent));
    });

    await act(async () => {
      await latest.start();
    });
    expect(latest.isListening).toBe(true);

    await act(async () => {
      root.unmount();
    });

    expect(mockMic.mic.stop).toHaveBeenCalledTimes(1);
    expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
  });

  it("should recover cleanly across React StrictMode mount -> cleanup -> remount cycles", async () => {
    const createdRuntimes: ReturnType<typeof createMockRuntime>[] = [];
    const createdMics: ReturnType<typeof createMockMicCapture>[] = [];
    let latest!: UseScribeReturn;

    function TestComponent() {
      latest = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => {
          const mock = createMockRuntime();
          createdRuntimes.push(mock);
          return mock.runtime;
        },
        micCaptureFactory: () => {
          const mock = createMockMicCapture();
          createdMics.push(mock);
          return mock.mic;
        },
      });
      return createElement("div", null, latest.status);
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(StrictMode, null, createElement(TestComponent)));
    });

    // After StrictMode simulated unmount + remount, the hook must still be usable
    await act(async () => {
      await latest.load();
    });
    expect(latest.status).toBe("ready");

    await act(async () => {
      await latest.start();
    });
    expect(latest.status).toBe("listening");

    await act(async () => {
      const result = await latest.stop();
      expect(result.transcript).toBe("hello world");
    });
    expect(latest.transcript).toBe("hello world");

    await act(async () => {
      const result = await latest.transcribe(new Float32Array([0.1, 0.2]));
      expect(result.transcript).toBe("recorded clip");
    });
    expect(latest.transcript).toBe("recorded clip");

    await act(async () => {
      root.unmount();
    });

    expect(createdRuntimes.length).toBeGreaterThanOrEqual(1);
    for (const mock of createdRuntimes) {
      expect(mock.runtime.dispose).toHaveBeenCalledTimes(1);
    }
  });

  it("should preserve INVALID_STATE behavior when destroy() is called explicitly while mounted", async () => {
    const mockRuntime = createMockRuntime();
    let latest!: UseScribeReturn;

    function TestComponent() {
      latest = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
      });
      return createElement("div", null, latest.status);
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(TestComponent));
    });

    await act(async () => {
      await latest.load();
      await latest.destroy();
    });

    expect(mockRuntime.runtime.dispose).toHaveBeenCalledTimes(1);
    await expect(latest.load()).rejects.toBeInstanceOf(ScribeError);
    await expect(latest.start()).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(latest.stop()).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(latest.transcribe(new Float32Array([0]))).rejects.toMatchObject({
      code: "INVALID_STATE",
    });

    await act(async () => {
      root.unmount();
    });
  });

  it("should handle repeated destroy(), reset() after destroy(), destroy() after unmount, and unmount during pending load()", async () => {
    let resolveFetch!: (res: Response) => void;
    const pendingFetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const mockRuntime = createMockRuntime();
    let latest!: UseScribeReturn;

    function TestComponent() {
      latest = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        cache: false,
        fetcher: pendingFetcher,
        runtimeFactory: () => mockRuntime.runtime,
      });
      return createElement("div", null, latest.status);
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(TestComponent));
    });

    // Start load and unmount while fetch is still in-flight
    let loadPromise!: Promise<void>;
    act(() => {
      loadPromise = latest.load();
    });

    await act(async () => {
      root.unmount();
    });

    // Calling destroy() after unmount resolves cleanly without recreating a controller
    await expect(latest.destroy()).resolves.toBeUndefined();
    await expect(latest.destroy()).resolves.toBeUndefined();

    // Resolve pending fetch and ensure in-flight load rejects cleanly without unhandled rejection
    resolveFetch(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
    await expect(loadPromise).rejects.toMatchObject({ name: "ScribeError" });

    // Also verify reset() after explicit destroy() is a safe no-op
    const root2 = createRoot(container);
    act(() => {
      root2.render(createElement(TestComponent));
    });
    await act(async () => {
      await latest.destroy();
      await latest.destroy();
      latest.reset();
    });
    await act(async () => {
      root2.unmount();
    });
  });

  it("should delegate setContext and forward context options on start and transcribe", async () => {
    const setContextSpy = vi.fn(async () => {});
    const mockRuntime = createMockRuntime({ setContext: setContextSpy });
    const mockMic = createMockMicCapture();
    let latest!: UseScribeReturn;

    function TestComponent() {
      latest = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        context: { title: "twoBoots" },
        cache: false,
        fetcher: createOkFetcher(),
        runtimeFactory: () => mockRuntime.runtime,
        micCaptureFactory: () => mockMic.mic,
      });
      return createElement("div", null, latest.status);
    }

    const root = createRoot(container);
    act(() => {
      root.render(createElement(TestComponent));
    });

    const startCtx = { title: "ReactBias", score: 2.0 };
    await act(async () => {
      await latest.start({ context: startCtx });
    });
    expect(mockRuntime.runtime.startStream).toHaveBeenLastCalledWith(startCtx);

    const liveCtx = { title: "LiveReact", caption: "Updated" };
    await act(async () => {
      await latest.setContext(liveCtx);
      await latest.setContext(null);
      await latest.stop();
    });
    expect(setContextSpy).toHaveBeenNthCalledWith(1, liveCtx);
    expect(setContextSpy).toHaveBeenNthCalledWith(2, null);

    const pcm = new Float32Array([0.1, -0.1]);
    const fileCtx = { title: "FileReact", score: 1.8 };
    await act(async () => {
      await latest.transcribe(pcm, { context: fileCtx });
    });
    expect(mockRuntime.runtime.transcribeBuffer).toHaveBeenLastCalledWith(pcm, fileCtx);

    await act(async () => {
      root.unmount();
    });
  });
});
