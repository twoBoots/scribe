# Proposal: TinyASR Context Biasing & Live Context Updates (`context-biasing`)

## Rationale
Telegram's TinyASR natively supports runtime context biasing via `tinyasr_session_set_context` and `tinyasr_file_set_context`, boosting rare and multi-piece domain terms (brand names, proper nouns, product jargon) while automatically filtering common single-piece BPE words. Currently `@twoBoots/scribe` does not expose these WASM entry points, so consumers cannot bias recognition for domain vocabulary at session start, during long listening sessions, or during file transcription, and the documentation does not explain how TinyASR context biasing works.

## User Benefit
- Developers can pass brand names, glossaries, and prompt context via `ScribeContext` (`title`, `description`, `caption`, `score`) in `createScribe`/`useScribe` options, per-call on `start({ context })` and `transcribe(audio, { context })`, or update/clear biasing mid-session with `setContext(context | null)`.
- Vue, React, and Svelte consumers get the same typed `setContext` method and options forwarding out of the box.
- Developers reading the VitePress docs get a concise, accurate guide to TinyASR context biasing written in twoBoots' voice (`/speak-like-me`).
- Playground users in both the docs demo and standalone demo can test context biasing before or during live listening sessions.

## Scope Boundaries
- **In scope:**
  - `tinyasr-worker`: Bind `tinyasr_session_set_context` and `tinyasr_file_set_context` in `wasm-engine.ts`, handle `setContext` and optional `context` payloads on `start`/`transcribe` in `handler.ts`.
  - `scribe-core`: Add `ScribeContext`, `ScribeStartOptions`, `ScribeTranscribeOptions`, `ScribeOptions.context`, `setContext(context | null)`, and worker runtime protocol support.
  - `vue-adapter`, `react-adapter`, `svelte-adapter`: Forward `setContext`, `start(options?)`, `transcribe(audio, options?)`, and re-export context types.
  - `docs-site`: Add `docs/guide/context-biasing.md`, update `docs/api/core.md` and sidebar nav, and add a collapsible Context Biasing panel to `docs/components/ScribeDemo.vue`.
  - `browser-demo`: Add a shared context helper (`demo/src/context-biasing.ts`) and collapsible Context Biasing panel to `demo/`.
- **Out of scope:**
  - Custom BPE vocabulary editing or model fine-tuning (TinyASR handles BPE filtering internally).
  - Paragraph model loading (`tinyasr_set_para`).
