# Implementation Plan: Svelte Adapter (`svelte-adapter`)

## Phase 1: Package & Build Configuration
- [x] Task: Configure `svelte` optional peer dependency and `./svelte` entrypoint (021de0a)
  - [x] Sub-task: Add `svelte` (`^4.0.0 || ^5.0.0`) to `peerDependencies` with `peerDependenciesMeta.svelte.optional = true`, add `svelte` to `devDependencies`, and install lockfile updates
  - [x] Sub-task: Add `./svelte` subpath export to `package.json` (`./dist/svelte/index.d.mts` and `./dist/svelte/index.mjs`)
  - [x] Sub-task: Add `svelte/index` entrypoint and externalize `svelte` / `svelte/*` in `tsdown.config.ts`
- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: a526c2b]
  - [x] Sub-task: Run `git fetch origin main` and verify workflow/spec sync
  - [x] Sub-task: Verify existing test suite (`CI=true npm test`) and typecheck (`npm run typecheck`) remain green
  - [x] Sub-task: Record Phase 1 checkpoint commit, Git Note, and push to `origin/svelte-adapter`

## Phase 2: `useScribe` Store Implementation & Component Lifecycle
- [x] Task: Implement `useScribe` Svelte `Readable<ScribeState>` store and lifecycle delegation (34d515f)
  - [x] Sub-task: Write failing unit tests in `src/svelte/use-scribe.test.ts` covering `Readable<ScribeState>` immediate emission, state update propagation, multiple subscribers, unsubscription, and bound/destructured lifecycle methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`) (Red)
  - [x] Sub-task: Implement `useScribe`, `UseScribeOptions`, and `SvelteScribeStore` in `src/svelte/use-scribe.ts` (Green)
  - [x] Sub-task: Refactor types and delegation for strict TypeScript compliance and clarity (Refactor)
- [x] Task: Implement `onDestroy` auto-cleanup, outside-component fallback, and SSR safety (34d515f)
  - [x] Sub-task: Write failing unit tests in `src/svelte/use-scribe.test.ts` covering `onDestroy` registration, idempotent teardown after manual `destroy()`, suppressed rejection on disposal failure, safe fallback when `onDestroy` throws outside component initialization, and SSR safety without browser globals (Red)
  - [x] Sub-task: Implement guarded `onDestroy` registration in `src/svelte/use-scribe.ts` (Green)
  - [x] Sub-task: Refactor and verify >80% coverage across `src/svelte/use-scribe.ts` (Refactor)
- [x] Task: Export `@twoBoots/scribe/svelte` barrel (34d515f)
  - [x] Sub-task: Write failing unit tests in `src/svelte/index.test.ts` verifying public exports of `src/svelte/index.ts` (Red)
  - [x] Sub-task: Create `src/svelte/index.ts` exporting `useScribe`, adapter types, and relevant core types (Green)
  - [x] Sub-task: Refactor and verify lint, formatting, and strict typecheck pass (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: 220e2e1]
  - [x] Sub-task: Run `git fetch origin main` and verify workflow/spec sync
  - [x] Sub-task: Run full quality gates (`CI=true npm run test:coverage`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`) and verify `dist/svelte/index.mjs` externalizes `svelte`
  - [x] Sub-task: Record Phase 2 checkpoint commit, Git Note, and push to `origin/svelte-adapter`
