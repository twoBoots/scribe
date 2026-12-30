# Implementation Plan: Vue 3 Adapter (`useScribe`)

## Phase 1: Package & Build Configuration (`./vue` Entrypoint)
- [x] Task: Configure `vue` peerDependency, devDependency, and `./vue` entrypoint (5ebf640)
  - [x] Sub-task: Add `vue` (`^3.3.0`) to `peerDependencies`, mark `vue` optional in `peerDependenciesMeta`, add `vue` to `devDependencies`, and add `./vue` to `exports` in `package.json`
  - [x] Sub-task: Add `'vue/index': 'src/vue/index.ts'` entry and `external: ['vue']` to `tsdown.config.ts`
  - [x] Sub-task: Install dependencies (`npm install`) and verify existing `npm run typecheck` and `CI=true npm test` pass
- [x] Task: Phase 1 Verification & Checkpoint [verified]

## Phase 2: Vue 3 Composable Implementation (`useScribe`)
- [x] Task: Reactive State & Bound Lifecycle Methods (`src/vue/use-scribe.ts`) (7c37c0d)
  - [x] Sub-task: Write unit tests in `src/vue/use-scribe.test.ts` for initial state, reactive ref updates across `load`/`progress`/`start`/`stop`/`transcribe`/`reset`/`error` transitions, readonly ref behavior, and destructured method delegation (Red)
  - [x] Sub-task: Implement `useScribe(options)` in `src/vue/use-scribe.ts` wrapping `createScribe(options)` with `shallowRef`, `readonly`, state synchronization, and bound lifecycle methods (Green)
  - [x] Sub-task: Refactor exported types (`UseScribeOptions`, `UseScribeReturn`) and verify strict TypeScript compliance (Refactor)
- [x] Task: Effect Scope Auto-Teardown & SSR Safety (7c37c0d)
  - [x] Sub-task: Write unit tests in `src/vue/use-scribe.test.ts` for `effectScope()` automatic `onScopeDispose` cleanup, standalone (no-scope) invocation without warnings, idempotent `destroy()`, and Node/SSR environment safety (Red)
  - [x] Sub-task: Implement `getCurrentScope()` + `onScopeDispose()` teardown wiring and idempotent `destroy()` cleanup in `src/vue/use-scribe.ts` (Green)
  - [x] Sub-task: Refactor and verify >80% statement, branch, function, and line coverage via `npm run test:coverage` (Refactor)
- [x] Task: Public Barrel Export & Bundle Verification (`src/vue/index.ts`) (7c37c0d)
  - [x] Sub-task: Write export verification tests for `src/vue/index.ts` (Red)
  - [x] Sub-task: Implement `src/vue/index.ts` exporting `useScribe` and TypeScript types (Green)
  - [x] Sub-task: Run `npm run build`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run test:coverage`, and verify `dist/vue/index.mjs` keeps `vue` external (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: 8e983a7]
