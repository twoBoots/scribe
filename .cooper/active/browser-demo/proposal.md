# Proposal: Browser Demo Playground

## Summary
Add a minimal, static browser playground under `demo/` that runs `@twoBoots/scribe` (`createScribe`) end-to-end in a real browser. The playground lets developers configure TinyASR WASM and `*.tzf.gz` model pack URLs, inspect live download progress and Cache API hits or misses, stream microphone audio with real-time partial and final transcripts, transcribe uploaded audio files, and verify error states.

## Problem
`@twoBoots/scribe` currently ships a tested TypeScript core (`src/core/`) with no runnable browser harness. Developers and maintainers cannot manually verify asset caching, microphone capture, file transcription, or error recovery in a browser without wiring a custom app first.

## Goals
- Provide a zero-framework, static browser playground (`demo/`) exercising `createScribe` end-to-end.
- Support configurable TinyASR WASM and `*.tzf.gz` model pack URLs with sensible defaults pointing to official Telegram TinyASR assets, plus an offline mock mode for local and CI verification.
- Display live download progress with an explicit Cache API hit/miss indicator.
- Support live microphone recording toggle (real-time partial and final transcript output), audio file upload transcription, and transcript/cache reset controls.
- Surface clear, actionable error banners for permission denial, unsupported browser APIs, and failed asset downloads, written in the `speak-like-me` voice (direct, concise, Australian English `-ise`, zero em-dashes).
- Emit a static build (`demo/dist/`) using relative asset paths so it can be served standalone or embedded directly inside the GitHub Pages VitePress docs site.

## Scope Guardrails

### In Scope
- `demo/` source, HTML/CSS shell, offline mock runtime, and static build output (`demo/dist/`).
- Unit tests covering demo config, error copy formatting, cache hit/miss detection, mock runtime, playground controller, and DOM view bindings with >80% coverage.
- Concise `demo/README.md` documenting local usage, offline mock mode, and static/GitHub Pages hosting.
- Root `package.json` scripts and config updates needed to build, typecheck, lint, and test `demo/`.

### Out of Scope
- Modifying `src/core/` public APIs or TinyASR worker internals (the demo consumes existing `src/core/` exports as-is).
- Adding frontend UI frameworks (Vue, React, Svelte) or new bundler dependencies (e.g., Vite) to `package.json`.
- Hosting or mirroring Telegram TinyASR model binaries inside this repository.
