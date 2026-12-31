import {
  createEngineInitError,
  createPermissionDeniedError,
  createTranscriptionError,
  type MicCaptureController,
  type ScribeAudioInput,
  type ScribeTranscriptEventPayload,
  type TinyAsrRuntime,
  type TinyAsrRuntimeCallbacks,
  type TinyAsrRuntimeInitParams,
  type TranscriptionResult,
} from "../../src/core/index.js";

export type MockFault =
  | "none"
  | "permission_denied"
  | "asset_load_failed"
  | "engine_init_failed"
  | "transcription_failed";

export interface MockHarnessOptions {
  chunkDelayMs?: number;
  micIntervalMs?: number;
  wasmBytes?: number;
  modelBytes?: number;
  fault?: MockFault;
}

export interface MockScribeHarness {
  fetcher: typeof fetch;
  runtimeFactory: () => TinyAsrRuntime;
  micCaptureFactory: () => MicCaptureController;
  audioDecoder: (input: ScribeAudioInput) => Promise<Float32Array>;
}

const DEFAULT_FINAL_TRANSCRIPT = "Testing Scribe offline mock mode.";

const STREAM_PHRASES = [
  "Testing",
  "Testing Scribe",
  "Testing Scribe offline mock",
  DEFAULT_FINAL_TRANSCRIPT,
] as const;

function delay(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function createChunkedResponse(totalBytes: number, chunkDelayMs: number): Response {
  const chunkCount = 4;
  const baseChunkSize = Math.max(1, Math.floor(totalBytes / chunkCount));
  let sentBytes = 0;

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (sentBytes >= totalBytes) {
        controller.close();
        return;
      }
      await delay(chunkDelayMs);
      const remaining = totalBytes - sentBytes;
      const nextSize = Math.min(baseChunkSize, remaining);
      controller.enqueue(new Uint8Array(nextSize));
      sentBytes += nextSize;
      if (sentBytes >= totalBytes) {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(totalBytes),
    },
  });
}

export function createMockScribeHarness(options: MockHarnessOptions = {}): MockScribeHarness {
  const {
    chunkDelayMs = 35,
    micIntervalMs = 350,
    wasmBytes = 16_384,
    modelBytes = 65_536,
    fault = "none",
  } = options;

  const fetcher: typeof fetch = async (input) => {
    if (fault === "asset_load_failed") {
      return new Response(null, { status: 503, statusText: "Simulated Offline Asset Failure" });
    }
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const size = url.endsWith(".wasm") ? wasmBytes : modelBytes;
    return createChunkedResponse(size, chunkDelayMs);
  };

  const runtimeFactory = (): TinyAsrRuntime => {
    let callbacks: TinyAsrRuntimeCallbacks = {};
    let chunkIndex = 0;
    let lastPartial = "";

    return {
      async init(_params: TinyAsrRuntimeInitParams, nextCallbacks: TinyAsrRuntimeCallbacks) {
        if (fault === "engine_init_failed") {
          throw createEngineInitError(new Error("Simulated WASM initialisation failure."));
        }
        callbacks = nextCallbacks;
      },
      async startStream() {
        chunkIndex = 0;
        lastPartial = "";
      },
      pushAudio(_chunk: Float32Array) {
        if (callbacks.onEvent) {
          const mockEvents: readonly ScribeTranscriptEventPayload[] = [
            { kind: "partial", source: "model", text: STREAM_PHRASES[0]! },
            {
              kind: "commit",
              source: "vad",
              text: `${STREAM_PHRASES[1]!}.`,
              segments: [{ text: `${STREAM_PHRASES[1]!}.`, startMs: 0, endMs: 700, isFinal: true }],
            },
            { kind: "partial", source: "model", text: "Offline mock stream" },
            {
              kind: "commit",
              source: "vad",
              text: "Offline mock stream running",
              segments: [
                { text: "Offline mock stream running", startMs: 750, endMs: 1200, isFinal: true },
              ],
            },
            {
              kind: "replace",
              source: "model",
              text: DEFAULT_FINAL_TRANSCRIPT,
              segments: [
                { text: DEFAULT_FINAL_TRANSCRIPT, startMs: 0, endMs: 1400, isFinal: true },
              ],
            },
          ];
          if (chunkIndex < mockEvents.length) {
            const event = mockEvents[chunkIndex]!;
            chunkIndex += 1;
            lastPartial = event.text;
            callbacks.onEvent(event);
          }
          return;
        }
        const phrase =
          STREAM_PHRASES[Math.min(chunkIndex, STREAM_PHRASES.length - 1)] ??
          DEFAULT_FINAL_TRANSCRIPT;
        chunkIndex += 1;
        lastPartial = phrase;
        callbacks.onPartial?.(phrase);
      },
      async stopStream(): Promise<TranscriptionResult> {
        if (fault === "transcription_failed") {
          throw createTranscriptionError(new Error("Simulated stream transcription failure."));
        }
        const transcript = lastPartial || DEFAULT_FINAL_TRANSCRIPT;
        return {
          transcript,
          segments: [
            {
              text: transcript,
              startMs: 0,
              endMs: Math.max(400, chunkIndex * 350),
              isFinal: true,
            },
          ],
        };
      },
      async transcribeBuffer(pcm16k: Float32Array): Promise<TranscriptionResult> {
        if (fault === "transcription_failed") {
          throw createTranscriptionError(new Error("Simulated file transcription failure."));
        }
        const durationMs = Math.max(250, Math.round((pcm16k.length / 16_000) * 1000));
        const transcript = `Offline mock transcript (${pcm16k.length} samples at 16 kHz).`;
        return {
          transcript,
          segments: [
            {
              text: transcript,
              startMs: 0,
              endMs: durationMs,
              isFinal: true,
            },
          ],
        };
      },
      dispose() {
        callbacks = {};
        chunkIndex = 0;
        lastPartial = "";
      },
    };
  };

  const micCaptureFactory = (): MicCaptureController => {
    let timerId: ReturnType<typeof setInterval> | null = null;

    return {
      async start(onChunk: (chunk: Float32Array) => void) {
        if (fault === "permission_denied") {
          throw createPermissionDeniedError(new Error("Simulated microphone permission denied."));
        }
        if (timerId !== null) {
          clearInterval(timerId);
        }
        timerId = setInterval(() => {
          onChunk(new Float32Array(1600));
        }, micIntervalMs);
      },
      async stop() {
        if (timerId !== null) {
          clearInterval(timerId);
          timerId = null;
        }
      },
    };
  };

  const audioDecoder = async (input: ScribeAudioInput): Promise<Float32Array> => {
    if (input instanceof Float32Array) {
      return input;
    }
    if (input instanceof ArrayBuffer) {
      return new Float32Array(Math.max(1600, Math.floor(input.byteLength / 2)));
    }
    const buffer = await input.arrayBuffer();
    return new Float32Array(Math.max(1600, Math.floor(buffer.byteLength / 2)));
  };

  return {
    fetcher,
    runtimeFactory,
    micCaptureFactory,
    audioDecoder,
  };
}
