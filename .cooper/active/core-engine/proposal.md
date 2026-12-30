# Proposal: Core Browser Engine & Package Scaffold (`core-engine`)

## Summary
Establish the `@twoBoots/scribe` TypeScript package scaffold and implement the framework-agnostic browser core (`scribe-core`) for running Telegram's **TinyASR** speech-to-text engine client-side.

## Rationale & User Benefit
Frontend applications in Vue, React, and Svelte need a reliable, low-latency, privacy-preserving speech-to-text layer without shipping framework-specific audio/WASM boilerplate or sending user audio to external servers. Separating the framework-agnostic core (`createScribe`) from the upcoming `useScribe` framework adapters ensures:
- Consistent lifecycle states, error types, and transcription behavior across Vue, React, and Svelte.
- Non-blocking UI execution via Web Worker orchestration and 16 kHz PCM audio capture.
- Fast repeat sessions via Cache API persistence for TinyASR's ~30–38 MiB gzipped model packs (`*.tzf.gz`).
- Clean, strictly typed, tree-shakeable ESM packaging built with `tsdown` and validated with Vitest + Oxc.

## Scope Boundaries

### In Scope
- Package and tooling scaffold (`package.json`, `tsconfig.json`, `tsdown.config.ts`, `vitest.config.ts`, Oxc lint/format scripts, GitHub Actions CI workflow).
- Framework-agnostic core engine (`@twoBoots/scribe/core` and default entrypoint) exposing `createScribe(options)`:
  - Configurable TinyASR WASM binary and model pack URLs (`wasmUrl`, `modelUrl`, optional `vadUrl` and custom `fetcher`).
  - Cache API asset loader with streaming download progress events and graceful fallback to uncached `fetch`.
  - Pluggable runtime/worker bridge (`TinyAsrEngine` adapter interface + default Web Worker bridge for TinyASR WASM) so tests and custom environments can inject deterministic mock runtimes.
  - Live microphone streaming pipeline (MediaDevices + Web Audio 16 kHz mono Float32 downsampling + chunk streaming to the engine).
  - Audio file / buffer transcription (`transcribe(audio)` accepting `Blob`, `ArrayBuffer`, or 16 kHz `Float32Array` PCM).
  - Observable state store (`subscribe`, `getState`) for idle/loading/ready/listening/transcribing/error states, download progress, partial transcript, final transcript, segments, and typed errors.
  - Deterministic resource cleanup (`stop`, `reset`, `destroy`) that releases MediaStream tracks, AudioContext nodes, and Worker instances.

### Out of Scope
- Framework-specific `useScribe` adapters for Vue, React, and Svelte (planned for a subsequent track once `scribe-core` is stable).
- Bundling or vendoring TinyASR binary/model assets inside the npm tarball.
- Server-side (Node.js) ASR inference or cloud fallback APIs.
