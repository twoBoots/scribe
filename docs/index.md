---
layout: home

hero:
  name: Scribe
  text: Browser-first TinyASR speech-to-text
  tagline: On-device transcription via WebAssembly and Web Workers for Vue, React, and Svelte. Zero server ASR dependencies.
  actions:
    - theme: brand
      text: Getting Started
      link: /guide/getting-started
    - theme: alt
      text: Core API
      link: /api/core
    - theme: alt
      text: Interactive Demo
      link: /demo

features:
  - title: On-device inference
    details: Runs Telegram TinyASR in a browser Web Worker via WebAssembly. Audio stays on the client.
  - title: Predictable state machine
    details: Explicit lifecycle states (idle, loading, ready, listening, transcribing, error) with streaming download progress and deterministic cleanup.
  - title: Browser Cache API storage
    details: Caches WASM and model binaries locally after the first fetch, falling back to uncached fetch when Cache API is unavailable.
  - title: Typed error contracts
    details: Every environment, permission, asset, runtime, and state failure surfaces a ScribeError with a discriminated ScribeErrorCode.
---
