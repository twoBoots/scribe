# Implementation Plan: VitePress Documentation Site (`docs-site`)

## Phase 1: Tech Stack, Tooling & Validation Harness
- [x] Task: Document VitePress in Tech Stack & Configure Scripts (585b40b)
  - [x] Sub-task: Update `.cooper/definition/tech-stack.md` to document VitePress under Documentation & Static Site Generation
  - [x] Sub-task: Install `vitepress` as a `devDependency`, add `docs:dev`, `docs:build`, and `docs:preview` to `package.json`, and ignore `docs/.vitepress/cache/` and `docs/.vitepress/dist/` in `.gitignore`
- [x] Task: Automated Docs Validation Suite (TDD) (1042432)
  - [x] Sub-task: Write failing Vitest tests verifying required docs pages, `package.json` docs scripts, zero em-dashes, zero kill-list marketing phrases, Australian English prose rules, and internal Markdown link integrity (Red)
  - [x] Sub-task: Scaffold `docs/.vitepress/config.ts` with `base: "/scribe/"`, `ignoreDeadLinks: false`, top nav, and sidebar structure (Green)
  - [x] Sub-task: Refactor validation helpers and verify `vitest` discovers and executes docs tests cleanly (Refactor)
- [x] Task: Phase 1 Verification & Checkpoint [checkpoint: 56c9fc4]
  - [x] Sub-task: Sync `origin/main`, run `CI=true npm test`, `npm run lint`, and `npm run typecheck`, commit checkpoint with Git Note, and push branch

## Phase 2: Core & Framework Documentation Pages
- [x] Task: Landing, Getting Started & Core API Pages (d57b7d5)
  - [x] Sub-task: Write/expand tests asserting required headings and TypeScript examples in `docs/index.md`, `docs/guide/getting-started.md`, and `docs/api/core.md` (Red)
  - [x] Sub-task: Author `docs/index.md`, `docs/guide/getting-started.md`, and `docs/api/core.md` in strict `speak-like-me` voice (Green)
  - [x] Sub-task: Review prose against `speak-like-me` rules and verify all `createScribe` signatures match `src/core/types.ts` (Refactor)
- [x] Task: TinyASR Assets & Caching Guide and Error Reference (2454561)
  - [x] Sub-task: Write/expand tests asserting coverage of all 6 `ScribeErrorCode` values and asset/caching options (`wasmUrl`, `modelUrl`, `vadUrl`, `workerUrl`, `cache`, `cacheName`) (Red)
  - [x] Sub-task: Author `docs/guide/assets-and-caching.md` and `docs/reference/errors.md` in strict `speak-like-me` voice (Green)
  - [x] Sub-task: Verify zero em-dashes, Australian English spelling, and accurate recovery steps (Refactor)
- [x] Task: Framework Guides (Vue, React, Svelte) (4c9d09c)
  - [x] Sub-task: Write/expand tests asserting copy-pasteable TypeScript `useScribe` blocks in `docs/guides/vue.md`, `docs/guides/react.md`, and `docs/guides/svelte.md` (Red)
  - [x] Sub-task: Author `docs/guides/vue.md`, `docs/guides/react.md`, and `docs/guides/svelte.md` in strict `speak-like-me` voice (Green)
  - [x] Sub-task: Cross-check consistent state names and option signatures across all three framework guides (Refactor)
- [x] Task: Phase 2 Verification & Checkpoint [checkpoint: ac18e31]
  - [x] Sub-task: Sync `origin/main`, run `CI=true npm test` and `npm run docs:build`, verify zero dead links, commit checkpoint with Git Note, and push branch

## Phase 3: Interactive Demo & GitHub Pages Deployment
- [x] Task: Embedded Interactive Demo (`ScribeDemo.vue` & `docs/demo.md`) (5e7fe6b)
  - [x] Sub-task: Write tests for the simulated demo runtime/controller flow and SSR-safe `<ClientOnly>` embedding in `docs/demo.md` (Red)
  - [x] Sub-task: Implement `docs/components/ScribeDemo.vue`, register it in `docs/.vitepress/theme/index.ts`, and author `docs/demo.md` with simulated + live URL modes and standalone link (Green)
  - [x] Sub-task: Verify `npm run docs:build` compiles cleanly with SSR and `npm run docs:preview` serves the demo under `/scribe/` (Refactor)
- [x] Task: GitHub Pages Workflow (`.github/workflows/docs.yml`) (a95718d)
  - [x] Sub-task: Write tests validating `.github/workflows/docs.yml` triggers (`push` on `main`, `pull_request`, `workflow_dispatch`), Pages permissions, build step (`npm run docs:build`), and artifact path (`docs/.vitepress/dist`) (Red)
  - [x] Sub-task: Create `.github/workflows/docs.yml` for automated GitHub Pages deployment (Green)
  - [x] Sub-task: Verify workflow YAML structure and PR build-only gating (Refactor)
- [x] Task: Phase 3 Verification & Checkpoint [checkpoint: a0b7686]
  - [x] Sub-task: Sync `origin/main`, run full verification (`npm run lint`, `npm run format:check`, `npm run typecheck`, `CI=true npm run test:coverage`, `npm run build`, `npm run docs:build`), commit checkpoint with Git Note, and push branch
