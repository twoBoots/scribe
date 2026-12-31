# Design: Long Listen History & Full Model/VAD Event Timeline (`long-listen-history`)

## Architecture Overview

```mermaid
flowchart LR
    WASM["TinyASR WASM + Silero VAD"] -->|partial / commit / replace| Engine["wasm-engine.ts"]
    Engine -->|onEvent| Handler["worker/handler.ts"]
    Handler -->|postMessage type:'event'| Bridge["core/worker-runtime.ts"]
    Bridge -->|callbacks.onEvent| Core["core/scribe.ts (ScribeState.events)"]
    Core --> Adapters["Vue / React / Svelte useScribe"]
    Core --> Demos["ScribeDemo.vue & demo/ (Clean History + Full Events Toggle)"]
```

## Core & Worker Data Contracts

### `src/core/types.ts`
```ts
export type ScribeTranscriptEventKind = "partial" | "commit" | "replace" | "final";
export type ScribeEventSource = "model" | "vad";

export interface ScribeTranscriptEventPayload {
  kind: ScribeTranscriptEventKind;
  source: ScribeEventSource;
  text: string;
  segments?: TranscriptSegment[];
}

export interface ScribeTranscriptEvent extends ScribeTranscriptEventPayload {
  id: number;
  timestampMs: number;
}
```

- `ScribeState` gains `events: ScribeTranscriptEvent[]` (initial `[]`, cleared on `reset()`, appended immutably on every event).
- `TinyAsrRuntimeCallbacks` gains `onEvent?: (event: ScribeTranscriptEventPayload) => void`.
- `WorkerOutboundMessage` gains `| { type: "event"; event: ScribeTranscriptEventPayload }`.
- `TinyAsrEngine.init` / `WasmTinyAsrEngineOptions` accepts optional `onEvent?: (event: ScribeTranscriptEventPayload) => void`.

### Event Semantics in `src/worker/wasm-engine.ts` & `src/core/scribe.ts`
1. **Official TinyASR WASM ABI**:
   - `event.type === "partial"`: emits `{ kind: "partial", source: "model", text }` (only when non-empty and changed from last partial).
   - `event.type === "commit"`: emits `{ kind: "commit", source: "vad", text: formatOfficialWords(event.words), segments: wordsToSegments(event.words) }`.
   - `event.type === "replace"`: emits `{ kind: "replace", source: "model", text: formatOfficialWords(event.words), segments: wordsToSegments(event.words) }`.
   - `stopStream()` / `transcribeBuffer()` completion: `scribe.ts` appends `{ kind: "final", source: "model", text: result.transcript, segments: result.segments }` when `result.transcript` is non-empty (and `stopStream` in `wasm-engine.ts` also emits any final `commit` events returned by `tinyasr_session_finish`).
2. **State Updates in `src/core/scribe.ts`**:
   - When `onEvent` receives `"partial"`: appends event to `state.events` and updates `partialTranscript`.
   - When `onEvent` receives `"commit"`: appends event to `state.events`, appends text/segments to `transcript`/`segments`, and clears `partialTranscript`.
   - When `onEvent` receives `"replace"`: appends event to `state.events`, replaces `transcript`/`segments` with the revised full text/segments, and clears `partialTranscript`.
   - When `onEvent` receives `"final"`: appends event to `state.events` and updates `transcript`/`segments`.
   - `reset()` clears `events: []` alongside `partialTranscript`, `transcript`, `segments`, and `error`.
3. **Framework Adapters**:
   - `src/vue/use-scribe.ts`: adds `events: Readonly<ShallowRef<ScribeTranscriptEvent[]>>`.
   - `src/react/use-scribe.ts`: adds `events: []` to `SERVER_SNAPSHOT` (flat state already spreads `ScribeState`).
   - `src/svelte/use-scribe.ts`: inherits `events` automatically via `Readable<ScribeState>`.

## Demo History View & Full Mode Toggle

### Pure History Derivation (`demo/src/transcript-history.ts`, re-exported via `docs/components/demo-controller.ts`)
- `deriveCommittedHistory(events: readonly ScribeTranscriptEvent[]): HistoryEntry[]`:
  - Builds the clean chronological sentence list from `commit` and `replace` events (with fallback to `final` when a runtime does not emit mid-stream `commit` events):
    - `commit` appends a new sentence entry `{ id, text, timestampMs, revised: false }`.
    - `replace` updates the latest entry (or replaces the list when full-context rewrite arrives) and marks `revised: true`.
    - `final` ensures any remaining un-committed final text appears if not already committed.
- `formatRelativeTime(timestampMs: number, sessionStartMs: number): string`: formats `+0.4s`, `+3.2s`, etc.

### Interactive Demos (`docs/components/ScribeDemo.vue` & `demo/`)
- **Clean Mode (default)**:
  - Chronological list of completed sentences as each VAD `commit` arrives during long listening.
  - Active `partialTranscript` pinned cleanly at the bottom while listening.
- **Full Mode Toggle** (`Show full model & VAD events`):
  - Interleaved chronological timeline showing every `ScribeTranscriptEvent` (`partial`, `commit`, `replace`, `final`) with colour-coded badges (`PARTIAL`, `VAD COMMIT`, `REWRITE`, `FINAL`), source label (`model` / `vad`), relative timestamp, and transcript text.
- **Simulated / Mock Long-Listen Flow**:
  - Updated in both `docs/components/demo-controller.ts` and `demo/src/mock-runtime.ts` to emit a multi-sentence sequence across chunks:
    1. `partial` ("Testing long") -> `partial` ("Testing long listen") -> `commit` (VAD: "Testing long listen windows.")
    2. `partial` ("Each sentence") -> `partial` ("Each sentence appears live") -> `replace` (model rewrite: "Each sentence appears live, with punctuation.") -> `commit` (VAD: "Each sentence appears live, with punctuation.")

## Reuse Check
- **`deriveCommittedHistory` / `formatRelativeTime` (`demo/src/transcript-history.ts`)**:
  1. Codebase: No existing helper converts `ScribeTranscriptEvent[]` into committed sentence history entries or relative timeline labels; sharing `demo/src/transcript-history.ts` across both `demo/` and `docs/` avoids duplicating logic.
  2. Preferred libraries (`tech-stack.md`): Empty — skipped.
  3. Declared dependencies (`package.json`): None provide Scribe event-log reduction.
