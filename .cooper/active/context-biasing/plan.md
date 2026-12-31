# Implementation Plan: Context Biasing & Live Context (`context-biasing`)

## Phase 1: Worker & Core Engine Context Biasing
- [x] Task: Core Types & Worker Runtime Protocol (b59c48f)
  - [x] Sub-task: Write unit tests for `ScribeContext`, `setContext`, `start({ context })`, `transcribe(audio, { context })`, and worker runtime `setContext`/`start`/`transcribe` messages (Red)
  - [x] Sub-task: Update `src/core/types.ts`, `src/core/worker-runtime.ts`, `src/core/scribe.ts`, and `src/core/index.ts` / `src/index.ts` exports (Green)
  - [x] Sub-task: Refactor & verify >80% coverage (Refactor)
- [x] Task: TinyASR WASM Engine & Worker Handler Context Bindings (b59c48f)
  - [x] Sub-task: Write unit tests for `tinyasr_session_set_context` (start, live update, clear with `null`, allocation cleanup) and `tinyasr_file_set_context` in `wasm-engine.test.ts` and `handler.test.ts` (Red)
  - [x] Sub-task: Implement context biasing in `src/worker/wasm-engine.ts` and `src/worker/handler.ts` (Green)
  - [x] Sub-task: Refactor & verify >80% coverage (Refactor)
- [x] Task: Phase 1 Verification & Checkpoint

## Phase 2: Framework Adapters (Vue, React, Svelte)
- [x] Task: Expose `setContext` and Context Options in Adapters
  - [x] Sub-task: Write unit tests for `setContext`, `start({ context })`, and `transcribe(audio, { context })` in Vue, React (including referential stability), and Svelte test suites (Red)
  - [x] Sub-task: Update `src/vue/`, `src/react/`, and `src/svelte/` adapters and type re-exports (Green)
  - [x] Sub-task: Refactor & verify >80% coverage (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint

## Phase 3: Documentation (`/speak-like-me`) & Interactive Demos
- [x] Task: VitePress Context Biasing Guide & Core API Docs
  - [x] Sub-task: Add `docs/guide/context-biasing.md` in twoBoots `/speak-like-me` voice, update `docs/api/core.md` and `docs/.vitepress/config.ts`
- [x] Task: Shared Context Helper & Interactive Demo Panels
  - [x] Sub-task: Write unit tests for `demo/src/context-biasing.ts` and demo context panel interactions (Red)
  - [x] Sub-task: Implement `demo/src/context-biasing.ts` and wire collapsible Context Biasing panels into `demo/` and `docs/components/ScribeDemo.vue` (Green)
  - [~] Sub-task: Verify `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run build:demo`, and `npm run docs:build` (Refactor)
- [ ] Task: Phase 3 Verification & Checkpoint
