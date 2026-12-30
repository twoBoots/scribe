# Interactive Demo

Test the `createScribe` state machine directly in the browser.

<ClientOnly>
  <ScribeDemo />
</ClientOnly>

## Modes

- **Simulated Mode (default)**: Runs the real `createScribe` controller with synthetic `runtimeFactory`, `micCaptureFactory`, and streaming `fetcher` adapters. Step through `idle` -> `loading` (with download progress) -> `ready` -> `listening` (partial updates) -> `ready` (final transcript) without hosting TinyASR binary weights.
- **Live URL Mode**: Supply your own hosted `wasmUrl`, `modelUrl`, and optional `workerUrl` to run live microphone capture or audio file transcription. Any load, permission, or runtime failure surfaces the typed `ScribeError.code` directly in the panel.

## Run Locally

Clone the [twoBoots/scribe repository](https://github.com/twoBoots/scribe) and start the local documentation server:

```bash
npm install
npm run docs:dev
```

For asset hosting headers and Cache API configuration, see [TinyASR Assets & Caching](/guide/assets-and-caching).
