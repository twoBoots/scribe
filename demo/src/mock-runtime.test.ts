import { describe, expect, it } from "vitest";
import { createScribe, type DownloadProgress } from "../../src/core/index.js";
import { createMockScribeHarness } from "./mock-runtime.js";

describe("mock-runtime", () => {
  it("should stream chunked download progress and run live mic streaming end-to-end via createScribe", async () => {
    const harness = createMockScribeHarness({
      chunkDelayMs: 0,
      micIntervalMs: 5,
      wasmBytes: 4096,
      modelBytes: 8192,
    });

    const progressEvents: DownloadProgress[] = [];
    const partials: string[] = [];

    const scribe = createScribe({
      wasmUrl: "https://mock.local/tinyasr.wasm",
      modelUrl: "https://mock.local/tinyasr-en.tzf.gz",
      cache: false,
      fetcher: harness.fetcher,
      runtimeFactory: harness.runtimeFactory,
      micCaptureFactory: harness.micCaptureFactory,
      audioDecoder: harness.audioDecoder,
    });

    scribe.subscribe((state) => {
      if (state.progress) {
        progressEvents.push(state.progress);
      }
      if (state.partialTranscript) {
        partials.push(state.partialTranscript);
      }
    });

    await scribe.load();
    expect(scribe.getState().status).toBe("ready");
    expect(progressEvents.some((event) => event.asset === "wasm")).toBe(true);
    expect(progressEvents.some((event) => event.asset === "model")).toBe(true);
    expect(progressEvents.some((event) => event.ratio !== null && event.ratio < 1)).toBe(true);

    await scribe.start();
    expect(scribe.getState().status).toBe("listening");

    await new Promise((resolve) => setTimeout(resolve, 30));
    const result = await scribe.stop();

    expect(partials.length).toBeGreaterThan(0);
    expect(result.transcript.length).toBeGreaterThan(0);
    expect(result.segments.length).toBeGreaterThan(0);
    expect(scribe.getState().status).toBe("ready");

    await scribe.destroy();
  });

  it("should transcribe Blob, ArrayBuffer, and Float32Array audio inputs offline", async () => {
    const harness = createMockScribeHarness({ chunkDelayMs: 0 });
    const scribe = createScribe({
      wasmUrl: "https://mock.local/tinyasr.wasm",
      modelUrl: "https://mock.local/tinyasr-en.tzf.gz",
      cache: false,
      fetcher: harness.fetcher,
      runtimeFactory: harness.runtimeFactory,
      micCaptureFactory: harness.micCaptureFactory,
      audioDecoder: harness.audioDecoder,
    });

    const blob = new Blob([new Uint8Array(3200)], { type: "audio/wav" });
    const blobResult = await scribe.transcribe(blob);
    expect(blobResult.transcript).toContain("Offline mock transcript");
    expect(blobResult.segments[0]?.isFinal).toBe(true);

    const bufResult = await scribe.transcribe(new ArrayBuffer(1600));
    expect(bufResult.transcript.length).toBeGreaterThan(0);

    const pcmResult = await scribe.transcribe(new Float32Array(800));
    expect(pcmResult.transcript.length).toBeGreaterThan(0);

    await scribe.destroy();
  });

  it("should inject asset load, engine init, permission denied, and transcription faults", async () => {
    const assetFault = createMockScribeHarness({ chunkDelayMs: 0, fault: "asset_load_failed" });
    const assetScribe = createScribe({
      wasmUrl: "https://mock.local/tinyasr.wasm",
      modelUrl: "https://mock.local/tinyasr-en.tzf.gz",
      cache: false,
      fetcher: assetFault.fetcher,
      runtimeFactory: assetFault.runtimeFactory,
    });
    await expect(assetScribe.load()).rejects.toMatchObject({ code: "ASSET_LOAD_FAILED" });
    await assetScribe.destroy();

    const initFault = createMockScribeHarness({ chunkDelayMs: 0, fault: "engine_init_failed" });
    const initScribe = createScribe({
      wasmUrl: "https://mock.local/tinyasr.wasm",
      modelUrl: "https://mock.local/tinyasr-en.tzf.gz",
      cache: false,
      fetcher: initFault.fetcher,
      runtimeFactory: initFault.runtimeFactory,
    });
    await expect(initScribe.load()).rejects.toMatchObject({ code: "ENGINE_INIT_FAILED" });
    await initScribe.destroy();

    const micFault = createMockScribeHarness({ chunkDelayMs: 0, fault: "permission_denied" });
    const micScribe = createScribe({
      wasmUrl: "https://mock.local/tinyasr.wasm",
      modelUrl: "https://mock.local/tinyasr-en.tzf.gz",
      cache: false,
      fetcher: micFault.fetcher,
      runtimeFactory: micFault.runtimeFactory,
      micCaptureFactory: micFault.micCaptureFactory,
    });
    await expect(micScribe.start()).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    await micScribe.destroy();

    const txFault = createMockScribeHarness({ chunkDelayMs: 0, fault: "transcription_failed" });
    const txScribe = createScribe({
      wasmUrl: "https://mock.local/tinyasr.wasm",
      modelUrl: "https://mock.local/tinyasr-en.tzf.gz",
      cache: false,
      fetcher: txFault.fetcher,
      runtimeFactory: txFault.runtimeFactory,
      audioDecoder: txFault.audioDecoder,
    });
    await expect(txScribe.transcribe(new Float32Array(100))).rejects.toMatchObject({
      code: "TRANSCRIPTION_FAILED",
    });
    await txScribe.destroy();
  });
});
