import { describe, expect, it, vi } from "vitest";
import { createDemoController } from "./controller.js";

function createInMemoryCacheStorage(): CacheStorage {
  const buckets = new Map<string, Map<string, Response>>();

  const getBucket = (name: string): Map<string, Response> => {
    let bucket = buckets.get(name);
    if (!bucket) {
      bucket = new Map();
      buckets.set(name, bucket);
    }
    return bucket;
  };

  return {
    open: vi.fn(async (name: string) => {
      const bucket = getBucket(name);
      return {
        match: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === "string" ? req : req.toString();
          const hit = bucket.get(key);
          return hit ? hit.clone() : undefined;
        }),
        put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
          const key = typeof req === "string" ? req : req.toString();
          bucket.set(key, res.clone());
        }),
      } as unknown as Cache;
    }),
    delete: vi.fn(async (name: string) => buckets.delete(name)),
  } as unknown as CacheStorage;
}

describe("demo controller", () => {
  it("should validate live URLs before issuing any network requests", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const controller = createDemoController({
      initialConfig: { mode: "live", wasmUrl: "not-a-url" },
      fetcher,
    });

    await controller.load();
    const state = controller.getState();

    expect(fetcher).not.toHaveBeenCalled();
    expect(state.banner?.code).toBe("CONFIG_INVALID");
    expect(state.banner?.detail).toContain("WASM URL");

    await controller.destroy();
  });

  it("should load assets in offline mock mode, report cache miss then hit, and clear cache", async () => {
    const cacheStorage = createInMemoryCacheStorage();
    const originalCaches = globalThis.caches;
    Object.defineProperty(globalThis, "caches", {
      value: cacheStorage,
      configurable: true,
    });

    try {
      const controller = createDemoController({
        initialConfig: { mode: "mock", cacheEnabled: true },
        cacheStorage,
        mockOptions: { chunkDelayMs: 0, micIntervalMs: 5 },
      });

      await controller.load();
      expect(controller.getState().scribe.status).toBe("ready");
      expect(controller.getState().cache).toEqual({ wasm: "miss", model: "miss" });

      // Recreate controller via config update with same URLs -> Cache hit
      await controller.updateConfig({ language: "en-AU" });
      expect(controller.getState().cache).toEqual({ wasm: "idle", model: "idle" });

      await controller.load();
      expect(controller.getState().scribe.status).toBe("ready");
      expect(controller.getState().cache).toEqual({ wasm: "hit", model: "hit" });

      const cleared = await controller.clearCache();
      expect(cleared).toBe(true);
      expect(controller.getState().cache).toEqual({ wasm: "idle", model: "idle" });
      expect(controller.getState().scribe.status).toBe("idle");

      // Subsequent load after clearCache must fetch fresh assets (cache miss)
      await controller.load();
      expect(controller.getState().scribe.status).toBe("ready");
      expect(controller.getState().cache).toEqual({ wasm: "miss", model: "miss" });

      await controller.destroy();
    } finally {
      Object.defineProperty(globalThis, "caches", {
        value: originalCaches,
        configurable: true,
      });
    }
  });

  it("should toggle live recording, render partials and finals, and reset transcripts", async () => {
    const controller = createDemoController({
      initialConfig: { mode: "mock", cacheEnabled: false },
      mockOptions: { chunkDelayMs: 0, micIntervalMs: 5 },
    });

    const partials: string[] = [];
    controller.subscribe((state) => {
      if (state.scribe.partialTranscript) {
        partials.push(state.scribe.partialTranscript);
      }
    });

    await controller.toggleRecording();
    expect(controller.getState().scribe.isListening).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 30));

    await controller.toggleRecording();
    expect(controller.getState().scribe.isListening).toBe(false);
    expect(controller.getState().scribe.status).toBe("ready");
    expect(partials.length).toBeGreaterThan(0);
    expect(controller.getState().scribe.transcript.length).toBeGreaterThan(0);

    controller.reset();
    expect(controller.getState().scribe.transcript).toBe("");
    expect(controller.getState().scribe.partialTranscript).toBe("");
    expect(controller.getState().scribe.status).toBe("ready");
    expect(controller.getState().banner).toBeNull();

    await controller.destroy();
  });

  it("should transcribe an uploaded audio file and record its file name", async () => {
    const controller = createDemoController({
      initialConfig: { mode: "mock", cacheEnabled: false },
      mockOptions: { chunkDelayMs: 0 },
    });

    const file = new Blob([new Uint8Array(4000)], { type: "audio/wav" });
    await controller.transcribeFile(file, "sample.wav");

    const state = controller.getState();
    expect(state.selectedFileName).toBe("sample.wav");
    expect(state.scribe.status).toBe("ready");
    expect(state.scribe.transcript).toContain("Offline mock transcript");
    expect(state.banner).toBeNull();

    await controller.destroy();
  });

  it("should surface actionable error banners when Scribe actions fail", async () => {
    const controller = createDemoController({
      initialConfig: { mode: "mock", cacheEnabled: false },
      mockOptions: { chunkDelayMs: 0, fault: "permission_denied" },
    });

    await controller.toggleRecording();
    const state = controller.getState();
    expect(state.banner?.code).toBe("PERMISSION_DENIED");
    expect(state.banner?.detail).toContain("microphone");

    await controller.destroy();
  });

  it("should destroy the previous Scribe instance when configuration changes", async () => {
    const destroySpy = vi.fn(async () => {});
    const createScribeStub = vi.fn(() => ({
      getState: () => ({
        status: "idle" as const,
        isReady: false,
        isListening: false,
        isLoading: false,
        progress: null,
        partialTranscript: "",
        transcript: "",
        segments: [],
        events: [],
        error: null,
      }),
      subscribe: () => () => {},
      load: vi.fn(async () => {}),
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => ({ transcript: "", segments: [] })),
      transcribe: vi.fn(async () => ({ transcript: "", segments: [] })),
      setContext: vi.fn(async () => {}),
      reset: vi.fn(),
      destroy: destroySpy,
    }));

    const controller = createDemoController({
      createScribeImpl: createScribeStub,
    });

    await controller.updateConfig({ wasmUrl: "https://example.com/custom.wasm" });
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(createScribeStub).toHaveBeenCalledTimes(2);

    await controller.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(2);
    // Idempotent second destroy call
    await controller.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(2);
  });

  it("should pass workerUrl in live mode and reject invalid config on record/transcribe", async () => {
    const createScribeStub = vi.fn(() => ({
      getState: () => ({
        status: "idle" as const,
        isReady: false,
        isListening: false,
        isLoading: false,
        progress: null,
        partialTranscript: "",
        transcript: "",
        segments: [],
        events: [],
        error: null,
      }),
      subscribe: () => () => {},
      load: vi.fn(async () => {}),
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => ({ transcript: "", segments: [] })),
      transcribe: vi.fn(async () => ({ transcript: "", segments: [] })),
      setContext: vi.fn(async () => {}),
      reset: vi.fn(),
      destroy: vi.fn(async () => {}),
    }));

    const controller = createDemoController({
      initialConfig: {
        mode: "live",
        workerUrl: "https://example.com/tinyasr-worker.js",
      },
      fetcher: vi.fn<typeof fetch>(),
      createScribeImpl: createScribeStub,
    });

    expect(createScribeStub).toHaveBeenCalledWith(
      expect.objectContaining({
        workerUrl: "https://example.com/tinyasr-worker.js",
      }),
    );

    const listener = vi.fn();
    const unsub = controller.subscribe(listener);
    await controller.updateConfig({ modelUrl: "" });
    expect(listener).toHaveBeenCalled();
    unsub();

    await controller.toggleRecording();
    expect(controller.getState().banner?.code).toBe("CONFIG_INVALID");

    await controller.transcribeFile(new Float32Array(10));
    expect(controller.getState().banner?.code).toBe("CONFIG_INVALID");

    await controller.destroy();
  });

  it("should serialise overlapping updateConfig calls without leaking ScribeController instances", async () => {
    const destroyResolvers: Array<() => void> = [];
    let instanceCount = 0;

    const createScribeStub = vi.fn(() => {
      instanceCount += 1;
      const id = instanceCount;
      return {
        getState: () => ({
          status: "idle" as const,
          isReady: false,
          isListening: false,
          isLoading: false,
          progress: null,
          partialTranscript: "",
          transcript: "",
          segments: [],
          events: [],
          error: null,
        }),
        subscribe: () => () => {},
        load: vi.fn(async () => {}),
        start: vi.fn(async () => {}),
        stop: vi.fn(async () => ({ transcript: "", segments: [] })),
        transcribe: vi.fn(async () => ({ transcript: "", segments: [] })),
        setContext: vi.fn(async () => {}),
        reset: vi.fn(),
        destroy: vi.fn(async () => {
          if (id === 1) {
            await new Promise<void>((resolve) => {
              destroyResolvers.push(resolve);
            });
          }
        }),
      };
    });

    const controller = createDemoController({
      createScribeImpl: createScribeStub,
    });

    const firstUpdate = controller.updateConfig({ language: "fr" });
    const secondUpdate = controller.updateConfig({ language: "de" });

    for (const resolve of destroyResolvers) {
      resolve();
    }
    await Promise.all([firstUpdate, secondUpdate]);

    // Only the initial instance (1) + the winning secondUpdate instance (2) should be created
    expect(createScribeStub).toHaveBeenCalledTimes(2);
    expect(controller.getState().config.language).toBe("de");

    await controller.destroy();
  });

  it("should track per-asset load indicators across idle, loading, loaded, error, skipped, and resets", async () => {
    const controller = createDemoController({
      initialConfig: { mode: "mock", cacheEnabled: false },
      mockOptions: { chunkDelayMs: 0 },
    });

    // Mock mode disables VAD so vad starts skipped
    expect(controller.getState().assets).toEqual({
      wasm: "idle",
      model: "idle",
      vad: "skipped",
    });

    const seenLoadingWasm: boolean[] = [];
    const unsub = controller.subscribe((state) => {
      if (state.assets.wasm === "loading") {
        seenLoadingWasm.push(true);
      }
    });

    await controller.load();
    expect(seenLoadingWasm.length).toBeGreaterThan(0);
    expect(controller.getState().assets).toEqual({
      wasm: "loaded",
      model: "loaded",
      vad: "skipped",
    });

    // Switching to live mode with vadUrl resets assets with vad idle
    await controller.updateConfig({
      mode: "live",
      vadUrl: "https://cdn.example/silero_vad.onnx.gz",
    });
    expect(controller.getState().assets).toEqual({
      wasm: "idle",
      model: "idle",
      vad: "idle",
    });

    // Clearing vadUrl marks vad as skipped
    await controller.updateConfig({ vadUrl: "" });
    expect(controller.getState().assets).toEqual({
      wasm: "idle",
      model: "idle",
      vad: "skipped",
    });

    // Clearing cache resets loaded indicators back to initial state
    await controller.updateConfig({ mode: "mock" });
    await controller.load();
    expect(controller.getState().assets.wasm).toBe("loaded");

    await controller.clearCache();
    expect(controller.getState().assets).toEqual({
      wasm: "idle",
      model: "idle",
      vad: "skipped",
    });

    // Live mode load failure marks the failing asset as error
    const failingController = createDemoController({
      initialConfig: {
        mode: "live",
        cacheEnabled: false,
        wasmUrl: "https://cdn.example/tinyasr.wasm",
        modelUrl: "https://cdn.example/model.tzf.gz",
        vadUrl: "",
      },
      fetcher: async () => new Response("Not Found", { status: 404, statusText: "Not Found" }),
    });
    await failingController.load();
    expect(failingController.getState().assets).toEqual({
      wasm: "error",
      model: "idle",
      vad: "skipped",
    });
    await failingController.destroy();

    unsub();
    await controller.destroy();
  });
});
