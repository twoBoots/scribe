# Implementation Plan: Long Listen Sentence History & Full Model/VAD Event Timeline (`long-listen-history`)

## Phase 1: Core & Worker Typed Streaming Event Pipeline (`scribe-core`, `tinyasr-worker`, Adapters)

- [~] Task: Core Types, Worker Bridge & Controller Event Log (`src/core/types.ts`, `src/core/worker-runtime.ts`, `src/core/scribe.ts`, `src/core/index.ts`, adapters)
  - [ ] Sub-task: Write unit tests in `src/core/worker-runtime.test.ts`, `src/core/scribe.test.ts`, and `src/vue/use-scribe.test.ts` verifying `{ type: "event", event }` forwarding, incremental `state.events` recording (`partial`, `commit`, `replace`, `final`), mid-stream `transcript`/`segments` updates, and `reset()` clearing `events` (Red)
  - [ ] Sub-task: Implement `ScribeTranscriptEvent` types, `WorkerOutboundMessage` `"event"` handling, `scribe.ts` `onEvent` reducer, and expose `events` in `src/vue/use-scribe.ts` + `src/react/use-scribe.ts` `SERVER_SNAPSHOT` (Green)
  - [ ] Sub-task: Refactor & verify strict types and >80% coverage (Refactor)
- [ ] Task: Forward Real TinyASR `partial`, `commit`, and `replace` Events from Worker (`src/worker/wasm-engine.ts`, `src/worker/handler.ts`)
  - [ ] Sub-task: Write unit tests in `src/worker/wasm-engine.test.ts` and `src/worker/handler.test.ts` verifying `onEvent` emission for official TinyASR `partial`, `commit` (`source: "vad"`), and `replace` (`source: "model"`) JSON events and `{ type: "event", event }` messages posted to the main thread (Red)
  - [ ] Sub-task: Wire `onEvent` through `createWasmTinyAsrEngine` and `createTinyAsrWorkerHandler` (Green)
  - [ ] Sub-task: Refactor & verify >80% coverage (Refactor)
- [ ] Task: Phase 1 Verification & Checkpoint

## Phase 2: Shared History Helper & Both Interactive Demos (`docs/` & `demo/`)

- [ ] Task: Shared Transcript History Helper & Multi-Sentence Mock/Simulated Flows (`demo/src/transcript-history.ts`, `demo/src/mock-runtime.ts`, `docs/components/demo-controller.ts`)
  - [ ] Sub-task: Write unit tests for `deriveCommittedHistory`, `formatRelativeTime`, and multi-sentence `partial -> commit -> partial -> replace -> commit -> final` simulated/mock flows (Red)
  - [ ] Sub-task: Implement `demo/src/transcript-history.ts` (re-exported via `docs/components/demo-controller.ts`) and update simulated/mock runtimes to emit realistic multi-sentence `partial`/`commit`/`replace` events (Green)
  - [ ] Sub-task: Refactor & verify >80% coverage (Refactor)
- [ ] Task: VitePress Demo & Browser Playground UI (`docs/components/ScribeDemo.vue`, `demo/index.html`, `demo/styles.css`, `demo/src/view.ts`)
  - [ ] Sub-task: Write unit tests in `docs/__tests__/demo.test.ts` and `demo/src/view.test.ts` verifying Clean mode chronological sentence history + pinned live partial, Full mode toggle showing interleaved `partial`/`commit`/`replace`/`final` events with badges/source/timestamps, and `speak-like-me` copy compliance (Red)
  - [ ] Sub-task: Implement Clean mode history list + Full mode toggle timeline (with light/dark accessible pill styles) in both `docs/components/ScribeDemo.vue` and `demo/` (Green)
  - [ ] Sub-task: Refactor & verify full quality gates (`lint`, `format:check`, `typecheck`, `CI=true npm run test:coverage`, `build`, `build:demo`, `docs:build`) (Refactor)
- [ ] Task: Phase 2 Verification & Checkpoint
