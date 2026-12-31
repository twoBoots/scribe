import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ScribeError, isScribeError, type ScribeState } from "../../src/index.js";
import { DOCS_DIR, readDocFile } from "./docs-validation.js";

describe("Interactive Demo controller (simulated and live modes)", () => {
  it("should drive createScribe through idle -> loading (with progress) -> ready -> listening (partial) -> ready (final)", async () => {
    const { createSimulatedDemoScribe } = await import("../components/demo-controller.js");
    const scribe = createSimulatedDemoScribe({ stepDelayMs: 5 });

    const statuses: string[] = [];
    const partials: string[] = [];
    let sawProgress = false;

    const unsubscribe = scribe.subscribe((state: ScribeState) => {
      statuses.push(state.status);
      if (state.progress !== null) {
        sawProgress = true;
      }
      if (state.partialTranscript) {
        partials.push(state.partialTranscript);
      }
    });

    expect(scribe.getState().status).toBe("idle");

    await scribe.load();
    expect(scribe.getState().status).toBe("ready");
    expect(sawProgress).toBe(true);

    await scribe.start();
    expect(scribe.getState().status).toBe("listening");

    await new Promise((resolveTimer) => setTimeout(resolveTimer, 40));
    expect(partials.length).toBeGreaterThan(0);

    const result = await scribe.stop();
    expect(scribe.getState().status).toBe("ready");
    expect(result.transcript.length).toBeGreaterThan(0);
    expect(result.segments.length).toBeGreaterThan(0);
    expect(statuses).toContain("loading");
    expect(statuses).toContain("listening");

    const fileResult = await scribe.transcribe(new Float32Array(1600));
    expect(fileResult.transcript.length).toBeGreaterThan(0);

    scribe.reset();
    expect(scribe.getState().transcript).toBe("");

    unsubscribe();
    await scribe.destroy();
  });

  it("should configure live mode with supplied wasmUrl/modelUrl and surface ScribeError on failure", async () => {
    const { createLiveDemoScribe } = await import("../components/demo-controller.js");
    const scribe = createLiveDemoScribe({
      wasmUrl: "https://example.invalid/tinyasr.wasm",
      modelUrl: "https://example.invalid/tinyasr.bin",
      fetcher: async () => new Response("Not Found", { status: 404, statusText: "Not Found" }),
    });

    let caught: unknown = null;
    try {
      await scribe.load();
    } catch (error) {
      caught = error;
    }

    expect(isScribeError(caught)).toBe(true);
    if (isScribeError(caught)) {
      expect(caught.code).toBe("ASSET_LOAD_FAILED");
    }
    expect(scribe.getState().status).toBe("error");
    expect(scribe.getState().error?.code).toBe("ASSET_LOAD_FAILED");

    await scribe.destroy();
  });

  it("should expose verified official TinyASR default URLs and wire custom workerFactory in live mode", async () => {
    const {
      DEFAULT_LIVE_MODEL_URL,
      DEFAULT_LIVE_VAD_URL,
      DEFAULT_LIVE_WASM_URL,
      createLiveDemoScribe,
    } = await import("../components/demo-controller.js");

    expect(DEFAULT_LIVE_WASM_URL).toMatch(/^https:\/\/.+\.wasm$/);
    expect(DEFAULT_LIVE_MODEL_URL).toMatch(/^https:\/\/.+\.tzf\.gz$/);
    expect(DEFAULT_LIVE_VAD_URL).toMatch(/^https:\/\/.+\.onnx\.gz$/);

    let workerCreated = false;
    const scribe = createLiveDemoScribe({
      wasmUrl: "https://example.invalid/tinyasr.wasm",
      modelUrl: "https://example.invalid/model.tzf.gz",
      vadUrl: "https://example.invalid/silero_vad.onnx.gz",
      fetcher: async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
      workerFactory: () => {
        workerCreated = true;
        const mockWorker = {
          onmessage: null as ((event: MessageEvent) => void) | null,
          onerror: null as ((event: ErrorEvent) => void) | null,
          postMessage(msg: { type: string; id?: number }) {
            if (msg.type === "init") {
              setTimeout(() => {
                mockWorker.onmessage?.({ data: { type: "ready", id: msg.id } } as MessageEvent);
              }, 0);
            }
          },
          terminate() {},
        };
        return mockWorker as unknown as Worker;
      },
    });

    await scribe.load();
    expect(workerCreated).toBe(true);
    expect(scribe.getState().status).toBe("ready");
    await scribe.destroy();
  });
});

describe("Interactive Demo page and VitePress theme wiring", () => {
  it("should embed ScribeDemo inside ClientOnly in docs/demo.md with simulated and live mode docs", () => {
    expect(existsSync(resolve(DOCS_DIR, "demo.md"))).toBe(true);
    const content = readDocFile("demo.md");
    expect(content).toContain("<ClientOnly>");
    expect(content).toContain("<ScribeDemo");
    expect(content).toContain("Simulated");
    expect(content).toContain("Live");
    expect(content).toContain("npm run docs:dev");
  });

  it("should register ScribeDemo in docs/.vitepress/theme/index.ts and provide ScribeDemo.vue", () => {
    expect(existsSync(resolve(DOCS_DIR, ".vitepress/theme/index.ts"))).toBe(true);
    expect(existsSync(resolve(DOCS_DIR, "components/ScribeDemo.vue"))).toBe(true);
  });

  it("should hide Load Model when ready and render WASM, Model, and VAD status pills in ScribeDemo.vue", () => {
    const vueSource = readDocFile("components/ScribeDemo.vue");
    expect(vueSource).toContain('v-if="!state.isReady"');
    expect(vueSource).toContain("reduceAssetIndicators");
    expect(vueSource).toContain("createInitialAssetIndicators");
    expect(vueSource).toContain('data-asset="wasm"');
    expect(vueSource).toContain('data-asset="model"');
    expect(vueSource).toContain('data-asset="vad"');
    expect(vueSource).toContain(":data-asset-status=");
    expect(vueSource).toContain('[data-asset-status="idle"]');
    expect(vueSource).toContain('[data-asset-status="loading"]');
    expect(vueSource).toContain('[data-asset-status="loaded"]');
    expect(vueSource).toContain('[data-asset-status="error"]');
    expect(vueSource).toContain('[data-asset-status="skipped"]');
    expect(vueSource).toContain('data-scribe="full-events-toggle"');
    expect(vueSource).toContain('data-view="clean"');
    expect(vueSource).toContain('data-view="full"');
    expect(vueSource).toContain(":global(.dark) .scribe-event-badge");
    expect(vueSource).not.toContain("\u2014");
  });
});

function makeScribeState(overrides: Partial<ScribeState> = {}): ScribeState {
  return {
    status: "idle",
    isReady: false,
    isListening: false,
    isLoading: false,
    progress: null,
    partialTranscript: "",
    transcript: "",
    segments: [],
    events: [],
    error: null,
    ...overrides,
  };
}

describe("Asset load indicator reducer", () => {
  const urlsWithVad = {
    wasmUrl: "https://cdn.example/tinyasr.wasm",
    modelUrl: "https://cdn.example/model.tzf.gz",
    vadUrl: "https://cdn.example/silero_vad.onnx.gz",
  };

  const urlsWithoutVad = {
    wasmUrl: "https://cdn.example/tinyasr.wasm",
    modelUrl: "https://cdn.example/model.tzf.gz",
    vadUrl: "   ",
  };

  it("should create initial idle indicators with vad idle or skipped", async () => {
    const { createInitialAssetIndicators } = await import("../components/demo-controller.js");
    expect(createInitialAssetIndicators(true)).toEqual({
      wasm: "idle",
      model: "idle",
      vad: "idle",
    });
    expect(createInitialAssetIndicators(false)).toEqual({
      wasm: "idle",
      model: "idle",
      vad: "skipped",
    });
  });

  it("should transition sequentially through wasm, model, and vad loading to loaded", async () => {
    const { createInitialAssetIndicators, reduceAssetIndicators } = await import(
      "../components/demo-controller.js"
    );

    let indicators = createInitialAssetIndicators(true);

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({ status: "loading", isLoading: true, progress: null }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loading", model: "idle", vad: "idle" });

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({
        status: "loading",
        isLoading: true,
        progress: { asset: "wasm", loaded: 50, total: 100, ratio: 0.5 },
      }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loading", model: "idle", vad: "idle" });

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({
        status: "loading",
        isLoading: true,
        progress: { asset: "wasm", loaded: 100, total: 100, ratio: 1 },
      }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loaded", model: "idle", vad: "idle" });

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({
        status: "loading",
        isLoading: true,
        progress: { asset: "model", loaded: 20, total: 100, ratio: 0.2 },
      }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loaded", model: "loading", vad: "idle" });

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({
        status: "loading",
        isLoading: true,
        progress: { asset: "model", loaded: 100, total: 100, ratio: 1 },
      }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loaded", model: "loaded", vad: "idle" });

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({
        status: "loading",
        isLoading: true,
        progress: { asset: "vad", loaded: 30, total: 100, ratio: 0.3 },
      }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loaded", model: "loaded", vad: "loading" });

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({
        status: "loading",
        isLoading: true,
        progress: { asset: "vad", loaded: 100, total: 100, ratio: 1 },
      }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loaded", model: "loaded", vad: "loaded" });

    indicators = reduceAssetIndicators(
      indicators,
      makeScribeState({ status: "ready", isReady: true }),
      urlsWithVad,
    );
    expect(indicators).toEqual({ wasm: "loaded", model: "loaded", vad: "loaded" });
  });

  it("should keep vad skipped when vadUrl is blank and reset on idle", async () => {
    const { createInitialAssetIndicators, reduceAssetIndicators } = await import(
      "../components/demo-controller.js"
    );

    const ready = reduceAssetIndicators(
      createInitialAssetIndicators(false),
      makeScribeState({ status: "ready", isReady: true }),
      urlsWithoutVad,
    );
    expect(ready).toEqual({ wasm: "loaded", model: "loaded", vad: "skipped" });

    const reset = reduceAssetIndicators(
      ready,
      makeScribeState({ status: "idle", isReady: false }),
      urlsWithoutVad,
    );
    expect(reset).toEqual({ wasm: "idle", model: "idle", vad: "skipped" });
  });

  it("should identify the failed asset for ASSET_LOAD_FAILED via URL match or fallback", async () => {
    const { reduceAssetIndicators } = await import("../components/demo-controller.js");

    const wasmFailed = reduceAssetIndicators(
      { wasm: "loading", model: "idle", vad: "idle" },
      makeScribeState({
        status: "error",
        error: new ScribeError(
          "ASSET_LOAD_FAILED",
          `Failed to load TinyASR asset from ${urlsWithVad.wasmUrl}.`,
        ),
      }),
      urlsWithVad,
    );
    expect(wasmFailed).toEqual({ wasm: "error", model: "idle", vad: "idle" });

    const modelFailed = reduceAssetIndicators(
      { wasm: "loaded", model: "loading", vad: "idle" },
      makeScribeState({
        status: "error",
        error: new ScribeError(
          "ASSET_LOAD_FAILED",
          `Failed to load TinyASR asset from ${urlsWithVad.modelUrl}.`,
        ),
      }),
      urlsWithVad,
    );
    expect(modelFailed).toEqual({ wasm: "loaded", model: "error", vad: "idle" });

    const vadFailed = reduceAssetIndicators(
      { wasm: "loaded", model: "loaded", vad: "loading" },
      makeScribeState({
        status: "error",
        error: new ScribeError(
          "ASSET_LOAD_FAILED",
          `Failed to load TinyASR asset from ${urlsWithVad.vadUrl}.`,
        ),
      }),
      urlsWithVad,
    );
    expect(vadFailed).toEqual({ wasm: "loaded", model: "loaded", vad: "error" });

    const fallbackModelFailed = reduceAssetIndicators(
      { wasm: "loaded", model: "loading", vad: "skipped" },
      makeScribeState({
        status: "error",
        error: new ScribeError("ASSET_LOAD_FAILED", "Network failed"),
      }),
      urlsWithoutVad,
    );
    expect(fallbackModelFailed).toEqual({ wasm: "loaded", model: "error", vad: "skipped" });

    const fallbackWasmFailed = reduceAssetIndicators(
      { wasm: "idle", model: "idle", vad: "idle" },
      makeScribeState({
        status: "error",
        error: new ScribeError("ASSET_LOAD_FAILED", "Network failed"),
      }),
      urlsWithVad,
    );
    expect(fallbackWasmFailed).toEqual({ wasm: "error", model: "idle", vad: "idle" });
  });

  it("should mark non-skipped assets as error on ENGINE_INIT_FAILED and preserve indicators on runtime errors", async () => {
    const { reduceAssetIndicators } = await import("../components/demo-controller.js");

    const initFailedWithVad = reduceAssetIndicators(
      { wasm: "loaded", model: "loaded", vad: "loaded" },
      makeScribeState({
        status: "error",
        error: new ScribeError("ENGINE_INIT_FAILED", "Failed to initialise TinyASR runtime."),
      }),
      urlsWithVad,
    );
    expect(initFailedWithVad).toEqual({ wasm: "error", model: "error", vad: "error" });

    const initFailedWithoutVad = reduceAssetIndicators(
      { wasm: "loaded", model: "loaded", vad: "skipped" },
      makeScribeState({
        status: "error",
        error: new ScribeError("ENGINE_INIT_FAILED", "Failed to initialise TinyASR runtime."),
      }),
      urlsWithoutVad,
    );
    expect(initFailedWithoutVad).toEqual({ wasm: "error", model: "error", vad: "skipped" });

    const permissionDenied = reduceAssetIndicators(
      { wasm: "loaded", model: "loaded", vad: "loaded" },
      makeScribeState({
        status: "error",
        error: new ScribeError("PERMISSION_DENIED", "Microphone permission denied."),
      }),
      urlsWithVad,
    );
    expect(permissionDenied).toEqual({ wasm: "loaded", model: "loaded", vad: "loaded" });
  });

  it("should emit partial, commit (vad), replace (model), and final events in simulated long-listen mode", async () => {
    const { createSimulatedDemoScribe, deriveCommittedHistory } = await import(
      "../components/demo-controller.js"
    );
    const scribe = createSimulatedDemoScribe({ stepDelayMs: 5 });

    await scribe.load();
    await scribe.start();
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 70));
    await scribe.stop();

    const kinds = scribe.getState().events.map((e) => e.kind);
    expect(kinds).toContain("partial");
    expect(kinds).toContain("commit");
    expect(kinds).toContain("replace");
    expect(kinds).toContain("final");

    const history = deriveCommittedHistory(scribe.getState().events);
    expect(history).toHaveLength(2);
    expect(history[0]?.text).toBe("Testing long listen windows.");
    expect(history[1]?.text).toBe("Each sentence is committed live, with punctuation.");
    expect(history[1]?.revised).toBe(true);

    await scribe.destroy();
  });
});
