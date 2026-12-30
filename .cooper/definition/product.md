# Product Definition

## Vision
**Scribe** (`useScribe`) is a lightweight, browser-first utility for running Telegram's **TinyASR** speech-to-text model directly on the client. It provides a framework-agnostic core wrapped in ergonomic, framework-idiomatic primitives (`useScribe`) for **Vue**, **React**, and **Svelte**, enabling low-latency, privacy-preserving browser speech recognition without server-side ASR dependencies.

## Target Audience
- Frontend and web application developers building voice-enabled interfaces in Vue, React, or Svelte.
- Teams needing on-device speech-to-text with simple lifecycle management, predictable reactive state, and minimal bundle overhead.

## Core Capabilities & Initial Scope
- **Framework-Agnostic Core**: Browser runtime orchestration for Telegram's TinyASR, including model loading/caching, microphone and audio stream capture, and transcription lifecycle management.
- **Framework Adapters (`useScribe`)**: Idiomatic reactive bindings for **Vue** (composable), **React** (hook), and **Svelte** (reactive adapter) sharing consistent contracts and strict TypeScript types.
- **Graceful State & Error Handling**: Explicit reactive states for model download/initialization progress, recording/transcribing status, partial/final transcripts, and browser capability or permission failures.

## Quality & Non-Functional Goals
- Strictly typed TypeScript API with tree-shakeable entrypoints (`core`, `vue`, `react`, `svelte`).
- Non-blocking UI thread (offloading heavy audio/inference work where browser capabilities permit) and privacy-first local execution.
- High reliability backed by >80% unit test coverage and clean browser/SSR safety.
