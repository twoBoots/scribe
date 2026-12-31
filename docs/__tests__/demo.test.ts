import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isScribeError, type ScribeState } from "../../src/index.js";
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
});
