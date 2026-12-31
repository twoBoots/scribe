# Proposal: Long Listen History & Full Model/VAD Event Timeline (`long-listen-history`)

## Summary
Expose typed mid-stream transcription and VAD events (`partial`, `commit`, `replace`, `final`) from `tinyasr-worker` through `scribe-core`, and add a long-listen sentence history view plus a **Full events** toggle to both interactive demos (`docs/components/ScribeDemo.vue` and `demo/`).

## Rationale & User Benefit
During long browser listening sessions, TinyASR and Silero VAD emit discrete mid-session `partial`, `commit` (end-of-utterance), and `replace` (full-context rewrite/punctuation) events. Currently, Scribe collapses mid-session output into a single `partialTranscript` string and waits until `stop()` to populate `transcript` and `segments`.

Surfacing typed streaming events in `scribe-core` and both interactive demos lets users:
- Watch completed sentences accumulate live as a chronological history during long listening sessions (Clean mode) with the active partial pinned at the bottom.
- Toggle **Full events** mode to inspect every raw model and VAD event (`partial`, `commit`, `replace`, `final`), including incomplete/superseded partial transcripts and where rewrites or commits occurred.
- Consume the same typed `events` stream in Vue, React, and Svelte applications via `useScribe`.

## Scope Boundaries

### In Scope
- `scribe-core`: Add `ScribeTranscriptEvent`, `ScribeTranscriptEventKind`, `ScribeEventSource`, `ScribeState.events`, `TinyAsrRuntimeCallbacks.onEvent`, and `WorkerOutboundMessage` `{ type: "event", event }` support (strictly additive; no breaking changes).
- `tinyasr-worker`: Forward live `partial`, `commit`, `replace`, and `final` events from `wasm-engine.ts` through `handler.ts` to the main thread.
- Framework adapters (`vue`, `react`, `svelte`): Expose `events` seamlessly (`vue` adds `events` ref; `react` and `svelte` inherit it via `ScribeState` and update `SERVER_SNAPSHOT`).
- Both interactive demos (`docs/components/ScribeDemo.vue` + `demo/`):
  - Multi-sentence simulated/mock long-listen sequence emitting `partial`, `commit`, `replace`, and `final` events.
  - Clean mode showing chronological committed sentences + live partial at bottom.
  - Full mode toggle showing the complete interleaved model/VAD event timeline with badges, source tags, and timestamps.
- `speak-like-me` voice compliance in all demo/docs UI copy.

### Out of Scope
- Persisting transcription history across browser reloads (localStorage/IndexedDB).
- Audio playback scrubbing per word.
