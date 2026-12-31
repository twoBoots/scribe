export type ScribeStatus = "idle" | "loading" | "ready" | "listening" | "transcribing" | "error";

export type ScribeErrorCode =
  | "UNSUPPORTED_ENVIRONMENT"
  | "PERMISSION_DENIED"
  | "ASSET_LOAD_FAILED"
  | "ENGINE_INIT_FAILED"
  | "TRANSCRIPTION_FAILED"
  | "INVALID_STATE";

export type AssetKind = "wasm" | "model" | "vad";

export interface DownloadProgress {
  asset: AssetKind;
  loaded: number;
  total: number | null;
  ratio: number | null;
}

export interface TranscriptSegment {
  text: string;
  startMs?: number;
  endMs?: number;
  isFinal: boolean;
}

export interface TranscriptionResult {
  transcript: string;
  segments: TranscriptSegment[];
}

export type ScribeTranscriptEventKind = "partial" | "commit" | "replace" | "final";

export type ScribeEventSource = "model" | "vad";

export interface ScribeTranscriptEventPayload {
  kind: ScribeTranscriptEventKind;
  source: ScribeEventSource;
  text: string;
  segments?: TranscriptSegment[];
}

export interface ScribeTranscriptEvent extends ScribeTranscriptEventPayload {
  id: number;
  timestampMs: number;
}

export interface LoadedScribeAssets {
  wasm: ArrayBuffer;
  model: ArrayBuffer;
  vad?: ArrayBuffer;
}

export interface TinyAsrRuntimeCallbacks {
  onPartial?: (text: string) => void;
  onFinal?: (result: TranscriptionResult) => void;
  onEvent?: (event: ScribeTranscriptEventPayload) => void;
  onError?: (error: Error) => void;
}

export interface TinyAsrRuntimeInitParams {
  wasm: ArrayBuffer;
  model: ArrayBuffer;
  vad?: ArrayBuffer;
  language?: string;
}

export interface ScribeContext {
  title?: string;
  description?: string;
  caption?: string;
  score?: number;
}

export interface ScribeStartOptions {
  context?: ScribeContext | null;
}

export interface ScribeTranscribeOptions {
  context?: ScribeContext | null;
}

export interface TinyAsrRuntime {
  init(params: TinyAsrRuntimeInitParams, callbacks: TinyAsrRuntimeCallbacks): Promise<void>;
  startStream(context?: ScribeContext | null): Promise<void>;
  setContext?(context: ScribeContext | null): Promise<void>;
  pushAudio(chunk: Float32Array): void;
  stopStream(): Promise<TranscriptionResult>;
  transcribeBuffer(
    pcm16k: Float32Array,
    context?: ScribeContext | null,
  ): Promise<TranscriptionResult>;
  dispose(): Promise<void> | void;
}

export interface ScribeErrorLike extends Error {
  readonly code: ScribeErrorCode;
}

export interface ScribeState {
  status: ScribeStatus;
  isReady: boolean;
  isListening: boolean;
  isLoading: boolean;
  progress: DownloadProgress | null;
  partialTranscript: string;
  transcript: string;
  segments: TranscriptSegment[];
  events: ScribeTranscriptEvent[];
  error: ScribeErrorLike | null;
}

export type ScribeAudioInput = Blob | ArrayBuffer | Float32Array;

export type ScribeListener = (state: ScribeState) => void;

export interface MicCaptureController {
  start(onChunk: (chunk: Float32Array) => void): Promise<void>;
  stop(): Promise<void>;
}

export interface ScribeOptions {
  wasmUrl: string;
  modelUrl: string;
  workerUrl?: string | URL;
  vadUrl?: string;
  language?: string;
  context?: ScribeContext;
  cacheName?: string;
  cache?: boolean;
  fetcher?: typeof fetch;
  runtimeFactory?: () => TinyAsrRuntime;
  micCaptureFactory?: () => MicCaptureController;
  audioDecoder?: (input: ScribeAudioInput) => Promise<Float32Array>;
}

export interface ScribeController {
  getState(): ScribeState;
  subscribe(listener: ScribeListener): () => void;
  load(signal?: AbortSignal): Promise<void>;
  start(options?: ScribeStartOptions): Promise<void>;
  stop(): Promise<TranscriptionResult>;
  transcribe(audio: ScribeAudioInput, options?: ScribeTranscribeOptions): Promise<TranscriptionResult>;
  setContext(context: ScribeContext | null): Promise<void>;
  reset(): void;
  destroy(): Promise<void>;
}
