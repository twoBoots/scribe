# Implementation Plan: React Adapter (`react-adapter`)

## Phase 1: Package, Build & Test Environment Configuration

- [x] Task: Configure React optional peer dependency, subpath export, and bundler externalization (7fd5e55)
  - [x] Sub-task: Add `react` (`>=18.0.0`) to `peerDependencies` with `peerDependenciesMeta.react.optional = true` and add `./react` subpath export in `package.json`
  - [x] Sub-task: Add React dev/test dependencies (`react`, `react-dom`, `@types/react`, `@types/react-dom`, `happy-dom`) to `package.json` and install lockfile updates
  - [x] Sub-task: Update `tsdown.config.ts` to add `'react/index': 'src/react/index.ts'` entrypoint and externalize `'react'`
- [x] Task: Phase 1 Verification & Checkpoint
  - [x] Sub-task: Synchronize workflow rules and living specs (`git fetch origin main`)
  - [x] Sub-task: Run `CI=true npm test && npm run typecheck` to confirm existing core suite remains green
  - [x] Sub-task: Perform manual verification of `package.json` and `tsdown.config.ts` config
  - [x] Sub-task: Create Phase 1 checkpoint commit, attach Git Note, and push branch (`git push origin react-adapter`)

## Phase 2: `useScribe` React Hook Implementation (TDD)

- [x] Task: Initial State, External Store Reactivity & Stable Action Callbacks (8e34a4b)
  - [x] Sub-task: Write failing unit tests in `src/react/use-scribe.test.ts` for initial idle flat state, reactive updates (`loading`, `progress`, `ready`, `listening`, `partialTranscript`, `transcript`, `segments`, `error`), `reset()`, and `===` callback identity stability across re-renders (Red)
  - [x] Sub-task: Implement `src/react/use-scribe.ts` wrapping `createScribe(options)` with `useSyncExternalStore` and `useCallback` action methods (Green)
  - [x] Sub-task: Refactor `src/react/use-scribe.ts` for clarity, strict typing, and Oxc lint/format compliance (Refactor)
- [x] Task: Unmount Cleanup, StrictMode Safety & Explicit Destroy Semantics (8e34a4b)
  - [x] Sub-task: Write failing unit tests in `src/react/use-scribe.test.ts` verifying `destroy()` on unmount, React `<StrictMode>` mount -> cleanup -> remount recovery with a fresh controller, and explicit `destroy()` preserving `INVALID_STATE` behavior (Red)
  - [x] Sub-task: Implement `useEffect` unmount cleanup with StrictMode-safe controller ref reset in `src/react/use-scribe.ts` (Green)
  - [x] Sub-task: Refactor lifecycle helpers and verify zero leaked listeners or unhandled rejections (Refactor)
- [x] Task: SSR Safety (`getServerSnapshot`) (58b5e70)
  - [x] Sub-task: Write failing SSR unit tests in `src/react/use-scribe.ssr.test.ts` rendering a `useScribe` component via `react-dom/server` (`renderToString`) in a Node environment without `window`/`Worker` (Red)
  - [x] Sub-task: Implement frozen cached `SERVER_SNAPSHOT` and wire `getServerSnapshot` into `useSyncExternalStore` (Green)
  - [x] Sub-task: Refactor and verify `src/react/use-scribe.ts` coverage exceeds 80% across statements, branches, functions, and lines (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint
  - [x] Sub-task: Synchronize workflow rules and living specs (`git fetch origin main`)
  - [x] Sub-task: Run `CI=true npm run test:coverage` and confirm all core + React tests pass with >80% coverage
  - [x] Sub-task: Perform manual verification of StrictMode and SSR test results
  - [x] Sub-task: Create Phase 2 checkpoint commit, attach Git Note, and push branch (`git push origin react-adapter`)

## Phase 3: Public Entrypoint, Bundle Externalization & Final Quality Gates

- [x] Task: Public `@twoBoots/scribe/react` Barrel & Build Verification (37925af)
  - [x] Sub-task: Write failing unit test verifying `@twoBoots/scribe/react` barrel exports `useScribe` and TypeScript types (Red)
  - [x] Sub-task: Implement `src/react/index.ts` exporting `useScribe`, `UseScribeOptions`, `UseScribeReturn`, and core types (Green)
  - [x] Sub-task: Run `npm run build` and verify `dist/react/index.mjs` and `dist/react/index.d.mts` are generated with `react` kept as an external import (Refactor)
- [x] Task: Phase 3 Verification & Checkpoint
  - [x] Sub-task: Synchronize workflow rules and living specs (`git fetch origin main`)
  - [x] Sub-task: Run full quality gate: `CI=true npm run test:coverage && npm run typecheck && npm run lint && npm run format:check && npm run build`
  - [x] Sub-task: Perform manual verification of built `dist/react/index.mjs` external imports and `.d.mts` declarations
  - [x] Sub-task: Create Phase 3 checkpoint commit, attach Git Note, and push branch (`git push origin react-adapter`)
