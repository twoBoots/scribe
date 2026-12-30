# React (`useScribe`)

The React adapter wraps `createScribe` in a hook backed by `useSyncExternalStore` (or subscribed state snapshots) and disposes the controller automatically when the component unmounts.

## Import

```ts
import { useScribe } from "@twoBoots/scribe/react";
```

## Basic Usage

```tsx
import { type ChangeEvent } from "react";
import { useScribe } from "@twoBoots/scribe/react";

export function VoiceInput() {
  const {
    status,
    isReady,
    isListening,
    isLoading,
    progress,
    partialTranscript,
    transcript,
    error,
    load,
    start,
    stop,
    transcribe,
    reset,
  } = useScribe({
    wasmUrl: "/assets/tinyasr.wasm",
    modelUrl: "/assets/tinyasr-model.bin",
    language: "en",
  });

  async function toggleRecording(): Promise<void> {
    if (isListening) {
      await stop();
    } else {
      await start();
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (file) {
      await transcribe(file);
    }
  }

  return (
    <section>
      <p>Status: {status}</p>

      {isLoading && progress && (
        <p>
          Loading {progress.asset}:{" "}
          {progress.ratio !== null ? `${Math.round(progress.ratio * 100)}%` : `${progress.loaded} B`}
        </p>
      )}

      <div>
        <button type="button" disabled={isLoading} onClick={() => void load()}>
          Preload Model
        </button>
        <button type="button" disabled={isLoading} onClick={() => void toggleRecording()}>
          {isListening ? "Stop" : isReady ? "Record" : "Load & Record"}
        </button>
        <button type="button" onClick={reset}>
          Reset
        </button>
      </div>

      <input type="file" accept="audio/*" onChange={(e) => void handleFileChange(e)} />

      {partialTranscript && <p>{partialTranscript}</p>}
      {transcript && <p>{transcript}</p>}

      {error && (
        <p role="alert">
          {error.code}: {error.message}
        </p>
      )}
    </section>
  );
}
```

## Lifecycle & Cleanup

- `useScribe` invokes `destroy()` in its cleanup effect on unmount, stopping active microphone tracks and terminating the TinyASR worker.
- Keep `wasmUrl` and `modelUrl` stable across renders (string literals, constants, or memoised config) to avoid unnecessary controller recreation.
- In Next.js App Router, add `"use client"` to any component calling `useScribe`. Do not call `start()` or `load()` during server rendering.

## Error Handling

Render `error.code` and `error.message` directly from hook state, or catch rejected promises from `load()`, `start()`, `stop()`, and `transcribe()` using `isScribeError`. See [Error Codes & Troubleshooting](/reference/errors).
