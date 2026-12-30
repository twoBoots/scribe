# Vue (`useScribe`)

The Vue adapter wraps `createScribe` in a composable that exposes reactive `ShallowRef` / `Ref` state fields and cleans up microphone capture and workers automatically on `onScopeDispose`.

## Import

```ts
import { useScribe } from "@twoBoots/scribe/vue";
```

## Basic Usage

```vue
<script setup lang="ts">
import { useScribe } from "@twoBoots/scribe/vue";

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
  if (isListening.value) {
    await stop();
  } else {
    await start();
  }
}
</script>

<template>
  <section>
    <p>Status: {{ status }}</p>

    <p v-if="isLoading && progress">
      Loading {{ progress.asset }}:
      {{ progress.ratio !== null ? `${Math.round(progress.ratio * 100)}%` : `${progress.loaded} B` }}
    </p>

    <button type="button" :disabled="isLoading" @click="load()">
      Preload Model
    </button>
    <button type="button" :disabled="isLoading" @click="toggleRecording">
      {{ isListening ? "Stop" : isReady ? "Record" : "Load & Record" }}
    </button>
    <button type="button" @click="reset()">Reset</button>

    <p v-if="partialTranscript">{{ partialTranscript }}</p>
    <p v-if="transcript">{{ transcript }}</p>

    <p v-if="error" role="alert">
      {{ error.code }}: {{ error.message }}
    </p>
  </section>
</template>
```

## Audio File Transcription

Pass a `File` or `Blob` directly to `transcribe()`:

```ts
async function onFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) {
    return;
  }
  await transcribe(file);
}
```

## Lifecycle & Cleanup

- `useScribe` binds `destroy()` to the active Vue effect scope (`onScopeDispose`). When the component unmounts, active microphone streams stop and the TinyASR worker terminates.
- Call `destroy()` manually if you need to release resources before unmount.
- In Nuxt or SSR apps, `useScribe` is safe to call during setup. Invoke `load()`, `start()`, or `transcribe()` only on the client (e.g. from event handlers or `onMounted`).

## Error Handling

Reactive `error` holds `ScribeErrorLike | null`. Methods (`load`, `start`, `stop`, `transcribe`) also reject with `ScribeError` when awaited. See [Error Codes & Troubleshooting](/reference/errors) for all `ScribeErrorCode` values.
