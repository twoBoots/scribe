# Implementation Plan: Fix Live Mode Model Loading & TinyASR WASM ABI (`fix-live-demo-tinyasr-abi`)

## Phase 1: Real TinyASR WASM ABI in `src/worker/wasm-engine.ts`
- [ ] Task: Add official `dkaraush/tinyasr` WASM ABI support & JSON word event parser
  - [ ] Sub-task: Write unit tests for official TinyASR WASM ABI (`env.now`, `tinyasr_load`, `tinyasr_session_*`, `tinyasr_file_*`, JSON `commit`/`replace`/`partial` events, error buffers, cleanup) (Red)
  - [ ] Sub-task: Implement official ABI support in `src/worker/wasm-engine.ts` while preserving existing simple ABI (Green)
  - [ ] Sub-task: Refactor & verify >80% coverage (Refactor)

## Phase 2: Wire Real Default URLs, `vadUrl`, and Bundled Worker in Both Interactive Demos
- [ ] Task: Update VitePress interactive demo (`docs/components/ScribeDemo.vue`, `docs/components/demo-controller.ts`) and tests
  - [ ] Sub-task: Update tests for `vadUrl`, verified default URLs, and default bundled worker wiring (Red)
  - [ ] Sub-task: Wire `?worker&url` default worker, `vadUrl`, and verified CORS-enabled URLs (Green)
- [ ] Task: Update standalone browser playground (`demo/`) and `demo/tsdown.config.ts`
  - [ ] Sub-task: Update `demo/src/*.test.ts` for verified defaults, `vadUrl`, and `./worker.js` output (Red)
  - [ ] Sub-task: Implement `demo/` config, controller, view, HTML, and `worker.js` build output (Green)
- [ ] Task: Verify all quality gates (`lint`, `format:check`, `typecheck`, `test:coverage`, `build`, `build:demo`, `docs:build`) and run fresh-context `cooper-review`
