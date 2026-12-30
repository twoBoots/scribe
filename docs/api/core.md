# Core API (`createScribe`)

Import the framework-agnostic core from `@twoBoots/scribe` or `@twoBoots/scribe/core`.

```ts
import { createScribe } from "@twoBoots/scribe";
```

## `createScribe(options: ScribeOptions): ScribeController`

Creates a stateful controller that manages TinyASR asset downloads, worker lifecycle, live microphone streaming, and audio buffer transcription.

### `ScribeOptions`

```ts
export interface ScribeOptions {
  wasmUrl: string;
  modelUrl: string;
  workerUrl?: string | URL;
  vadUrl?: string;
  language?: string;
  cacheName?: string;
  cache?: boolean;
  fetcher?: typeof fetch;
  runtimeFactory?: () => TinyAsrRuntime;
  micCaptureFactory?: () => MicCaptureController;
  audioDecoder?: (input: ScribeAudioInput) => Promise<Float32Array>;
}
```

| Option | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `wasmUrl` | Yes | - | URL to the TinyASR WebAssembly binary. |
| `modelUrl` | Yes | - | URL to the TinyASR model weights file. |
| `workerUrl` | No | Built-in worker | Custom Web Worker script URL for TinyASR execution. |
| `vadUrl` | No | `undefined` | Optional voice activity detection binary URL. |
| `language` | No | `undefined` | Optional language hint forwarded to `runtime.init`. |
| `cache` | No | `true` | Enables or disables browser Cache API persistence. |
| `cacheName` | No | `"scribe-tinyasr-v1"` | Cache bucket name used with `caches.open`. |
| `fetcher` | No | `globalThis.fetch` | Custom fetch implementation for tests or custom headers. |
| `runtimeFactory` | No | Default worker runtime | Custom `TinyAsrRuntime` factory (useful for tests or custom workers). |
| `micCaptureFactory` | No | Default Web Audio capture | Custom `MicCaptureController` factory. |
| `audioDecoder` | No | Default 16 kHz mono decoder | Custom decoder for `transcribe(audio)` inputs. |

## State Model

### `ScribeStatus`

```ts
export type ScribeStatus =
  | "idle"
  | "loading"
  | "ready"
  | "listening"
  | "transcribing"
  | "error";
```

### `ScribeState`

```ts
export interface ScribeState {
  status: ScribeStatus;
  isReady: boolean;
  isListening: boolean;
  isLoading: boolean;
  progress: DownloadProgress | null;
  partialTranscript: string;
  transcript: string;
  segments: TranscriptSegment[];
  error: ScribeErrorLike | null;
}
```

- `isReady` is `true` when `status` is `"ready"`, `"listening"`, or `"transcribing"`.
- `isListening` is `true` only when `status === "listening"`.
- `isLoading` is `true` only when `status === "loading"`.

### `DownloadProgress`

```ts
export type AssetKind = "wasm" | "model" | "vad";

export interface DownloadProgress {
  asset: AssetKind;
  loaded: number;
  total: number | null;
  ratio: number | null;
}
```

`total` and `ratio` are `null` when the server omits the `Content-Length` response header during streaming downloads.

### `TranscriptSegment` & `TranscriptionResult`

```ts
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
```

## Controller Methods (`ScribeController`)

```ts
export interface ScribeController {
  getState(): ScribeState;
  subscribe(listener: ScribeListener): () => void;
  load(signal?: AbortSignal): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<TranscriptionResult>;
  transcribe(audio: ScribeAudioInput): Promise<TranscriptionResult>;
  reset(): void;
  destroy(): Promise<void>;
}
```

### `getState()`

Returns the current `ScribeState` snapshot synchronously.

### `subscribe(listener)`

Registers a state listener invoked on every state transition. Returns an unsubscribe function.

```ts
const unsubscribe = scribe.subscribe((state) => {
  if (state.isLoading && state.progress?.ratio !== null && state.progress) {
    console.log(`${state.progress.asset}: ${Math.round(state.progress.ratio * 100)}%`);
  }
});
```

### `load(signal?)`

Downloads configured assets (using Cache API when enabled), initialises the TinyASR runtime, and transitions to `"ready"`.

- Concurrent `load()` calls reuse the same in-flight promise.
- Calling `load()` once loaded is a no-op.
- Pass an `AbortSignal` to cancel an in-flight download.

### `start()`

Starts live microphone capture, resamples audio to 16 kHz mono `Float32Array` PCM, and streams chunks to the runtime.

- Automatically calls `load()` if the model is not yet loaded.
- Transitions to `"listening"` once microphone capture and runtime streaming start.
- Rejects with `INVALID_STATE` if `transcribe()` is currently running.

### `stop()`

Stops microphone tracks and audio nodes, flushes the runtime stream, updates `transcript` and `segments`, transitions back to `"ready"`, and resolves with `TranscriptionResult`.

### `transcribe(audio)`

Transcribes an existing audio input (`Blob | ArrayBuffer | Float32Array`) offline.

```ts
const response = await fetch("/samples/clip.wav");
const blob = await response.blob();
const result = await scribe.transcribe(blob);
console.log(result.transcript, result.segments);
```

- Automatically calls `load()` if the model is not yet loaded.
- Normalises `Blob` and `ArrayBuffer` inputs to 16 kHz mono PCM via Web Audio decoding.
- Passes `Float32Array` inputs straight through (assumed to be 16 kHz mono PCM).
- Rejects with `INVALID_STATE` if `status` is `"listening"` or `"transcribing"`.

### `reset()`

Clears `partialTranscript`, `transcript`, `segments`, and `error`. Keeps the loaded model in `"ready"` state (or `"idle"` if unloaded). Preserves active `"loading"`, `"listening"`, and `"transcribing"` statuses.

### `destroy()`

Aborts in-flight loads, stops active microphone capture, disposes the TinyASR worker runtime, and clears all subscribers. Subsequent calls to `load`, `start`, `stop`, or `transcribe` reject with `ScribeError` (`INVALID_STATE`).
