# Getting Started

`@twoBoots/scribe` runs Telegram's TinyASR speech-to-text model directly in the browser using WebAssembly and Web Workers.

## Install

```bash
npm install @twoBoots/scribe
```

```bash
pnpm add @twoBoots/scribe
```

## Browser Requirements

Scribe requires a browser environment with:

- `WebAssembly` for TinyASR model execution
- `Worker` for off-main-thread inference
- `navigator.mediaDevices.getUserMedia` and `AudioContext` for live microphone capture
- Secure context (`https://` or `http://localhost`) for microphone permissions and the Cache API

When Scribe is imported during SSR (Node.js), module evaluation is safe. Calling `start()` or initialising the default worker runtime outside a browser rejects with `ScribeError` (`UNSUPPORTED_ENVIRONMENT`).

## Quick Start

Host your TinyASR `.wasm` and `.bin` model files on your static origin or CDN, then create a controller with `createScribe`:

```ts
import { createScribe, isScribeError } from "@twoBoots/scribe";

const scribe = createScribe({
  wasmUrl: "/assets/tinyasr.wasm",
  modelUrl: "/assets/tinyasr-model.bin",
  language: "en",
});

const unsubscribe = scribe.subscribe((state) => {
  console.log(state.status, state.partialTranscript || state.transcript);
});

try {
  await scribe.load();
  await scribe.start();

  // Later, stop capture and flush the final transcript:
  const result = await scribe.stop();
  console.log("Final transcript:", result.transcript);
} catch (error) {
  if (isScribeError(error)) {
    console.error(error.code, error.message);
  }
} finally {
  unsubscribe();
  await scribe.destroy();
}
```

`start()` and `transcribe()` call `load()` automatically if the model is not yet loaded. Calling `load()` ahead of time lets you display download progress before the user presses record.

## Next Steps

- Read the [Core API reference](/api/core) for full `createScribe` options, state fields, and lifecycle methods.
- Configure self-hosted binaries in [TinyASR Assets & Caching](/guide/assets-and-caching).
- Use framework adapters in [Vue](/guides/vue), [React](/guides/react), or [Svelte](/guides/svelte).
- Review typed recovery flows in [Error Codes & Troubleshooting](/reference/errors).
