import {
  createScribe,
  createWorkerTinyAsrRuntime,
  type MicCaptureController,
  type ScribeContext,
  type ScribeController,
  type ScribeTranscriptEventPayload,
  type TinyAsrRuntime,
  type TinyAsrRuntimeCallbacks,
  type TranscriptionResult,
} from "../../src/index.js";
export {
  createInitialAssetIndicators,
  reduceAssetIndicators,
  type AssetIndicators,
  type AssetIndicatorUrls,
  type AssetLoadStatus,
} from "../../demo/src/asset-indicators.js";
export {
  DEFAULT_CONTEXT_SCORE,
  createEmptyContextForm,
  formatContextSummary,
  normalizeContextForm,
  type ContextBiasingFormInput,
  type ContextBiasingParseResult,
} from "../../demo/src/context-biasing.js";
export {
  EVENT_KIND_LABELS,
  deriveCommittedHistory,
  formatRelativeTime,
  type HistorySentenceEntry,
} from "../../demo/src/transcript-history.js";

export const DEFAULT_LIVE_WASM_URL = "https://dkaraush.github.io/tinyasr/web/tinyasr.wasm";
export const DEFAULT_LIVE_MODEL_URL =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-es-it-pt.tzf.gz";
export const DEFAULT_LIVE_VAD_URL =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz";

export interface SimulatedDemoOptions {
  stepDelayMs?: number;
  context?: ScribeContext;
}

export interface LiveDemoConfig {
  wasmUrl: string;
  modelUrl: string;
  vadUrl?: string;
  workerUrl?: string;
  workerFactory?: () => Worker;
  language?: string;
  context?: ScribeContext;
  fetcher?: typeof fetch;
}

const SIMULATED_STREAM_EVENTS: readonly ScribeTranscriptEventPayload[] = [
  { kind: "partial", source: "model", text: "Testing long listen" },
  { kind: "partial", source: "model", text: "Testing long listen windows" },
  {
    kind: "commit",
    source: "vad",
    text: "Testing long listen windows.",
    segments: [{ text: "Testing long listen windows.", startMs: 0, endMs: 1200, isFinal: true }],
  },
  { kind: "partial", source: "model", text: "Each sentence is" },
  { kind: "partial", source: "model", text: "Each sentence is committed live" },
  {
    kind: "commit",
    source: "vad",
    text: "Each sentence is committed live",
    segments: [
      { text: "Each sentence is committed live", startMs: 1300, endMs: 2500, isFinal: true },
    ],
  },
  {
    kind: "replace",
    source: "model",
    text: "Testing long listen windows. Each sentence is committed live, with punctuation.",
    segments: [
      { text: "Testing long listen windows.", startMs: 0, endMs: 1200, isFinal: true },
      {
        text: "Each sentence is committed live, with punctuation.",
        startMs: 1300,
        endMs: 2800,
        isFinal: true,
      },
    ],
  },
];

const FINAL_SIMULATED_PHRASE =
  "Testing long listen windows. Each sentence is committed live, with punctuation.";

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function createSyntheticStreamFetcher(stepDelayMs: number): typeof fetch {
  return async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const chunkCount = 4;
    const chunkSize = 256;
    const totalBytes = chunkCount * chunkSize;
    const signal = init?.signal ?? undefined;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for (let i = 0; i < chunkCount; i += 1) {
            await delay(stepDelayMs, signal);
            controller.enqueue(new Uint8Array(chunkSize));
          }
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "content-length": String(totalBytes),
        "content-type": "application/octet-stream",
      },
    });
  };
}

export function createSimulatedDemoScribe(options: SimulatedDemoOptions = {}): ScribeController {
  const stepDelayMs = options.stepDelayMs ?? 180;

  return createScribe({
    wasmUrl: "https://demo.local/tinyasr.wasm",
    modelUrl: "https://demo.local/tinyasr-model.bin",
    context: options.context,
    cache: false,
    fetcher: createSyntheticStreamFetcher(stepDelayMs),
    runtimeFactory: (): TinyAsrRuntime => {
      let activeCallbacks: TinyAsrRuntimeCallbacks = {};
      let chunkIndex = 0;

      return {
        async init(_params, callbacks) {
          activeCallbacks = callbacks;
          await delay(stepDelayMs);
        },
        async startStream() {
          chunkIndex = 0;
        },
        pushAudio() {
          if (chunkIndex < SIMULATED_STREAM_EVENTS.length) {
            const event = SIMULATED_STREAM_EVENTS[chunkIndex]!;
            chunkIndex += 1;
            activeCallbacks.onEvent?.(event);
          }
        },
        async stopStream(): Promise<TranscriptionResult> {
          const result: TranscriptionResult = {
            transcript: FINAL_SIMULATED_PHRASE,
            segments: [{ text: FINAL_SIMULATED_PHRASE, startMs: 0, endMs: 2400, isFinal: true }],
          };
          activeCallbacks.onFinal?.(result);
          return result;
        },
        async transcribeBuffer(pcm16k: Float32Array): Promise<TranscriptionResult> {
          await delay(stepDelayMs);
          const durationMs = Math.max(250, Math.round((pcm16k.length / 16000) * 1000));
          const text = "Simulated audio file transcription complete.";
          return {
            transcript: text,
            segments: [{ text, startMs: 0, endMs: durationMs, isFinal: true }],
          };
        },
        dispose() {
          activeCallbacks = {};
        },
      };
    },
    micCaptureFactory: (): MicCaptureController => {
      let timer: ReturnType<typeof setInterval> | null = null;
      return {
        async start(onChunk) {
          onChunk(new Float32Array(1600));
          timer = setInterval(() => {
            onChunk(new Float32Array(1600));
          }, Math.max(stepDelayMs, 5));
        },
        async stop() {
          if (timer !== null) {
            clearInterval(timer);
            timer = null;
          }
        },
      };
    },
    audioDecoder: async () => new Float32Array(16000),
  });
}

export function createLiveDemoScribe(config: LiveDemoConfig): ScribeController {
  const customWorkerUrl = config.workerUrl?.trim() || undefined;
  return createScribe({
    wasmUrl: config.wasmUrl,
    modelUrl: config.modelUrl,
    vadUrl: config.vadUrl?.trim() || undefined,
    workerUrl: customWorkerUrl,
    runtimeFactory:
      !customWorkerUrl && config.workerFactory
        ? () => createWorkerTinyAsrRuntime({ workerFactory: config.workerFactory })
        : undefined,
    language: config.language || undefined,
    context: config.context,
    fetcher: config.fetcher,
  });
}
