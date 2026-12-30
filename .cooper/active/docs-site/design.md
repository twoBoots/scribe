# Design: VitePress Documentation Site (`docs-site`)

## Architecture Overview
The documentation site uses **VitePress** (Vue 3 + Vite static site generator) located in `docs/` at the repository root. Static assets compile to `docs/.vitepress/dist` with `base: "/scribe/"` for GitHub Pages hosting at `https://twoboots.github.io/scribe/`.

```
docs/
├── .vitepress/
│   ├── config.ts                 # Site metadata, base: "/scribe/", nav, sidebar, search
│   └── theme/
│       └── index.ts              # Extends default theme; registers ScribeDemo component
├── components/
│   └── ScribeDemo.vue            # Interactive browser demo component
├── index.md                      # Home page (hero + concise feature cards)
├── guide/
│   ├── getting-started.md        # Install, quick start, browser requirements
│   └── assets-and-caching.md     # TinyASR WASM/model hosting, CORS/COOP/COEP, Cache API
├── api/
│   └── core.md                   # createScribe, ScribeOptions, ScribeState, methods
├── guides/
│   ├── vue.md                    # Vue useScribe guide
│   ├── react.md                  # React useScribe guide
│   └── svelte.md                 # Svelte useScribe guide
├── reference/
│   └── errors.md                 # ScribeError, isScribeError, all 6 ScribeErrorCode values
└── demo.md                       # Interactive demo page + link to standalone demo
```

## Tech-Stack Change
Adding `vitepress` (as a `devDependency` in `package.json`) is a deliberate tech-stack addition. Per `.cooper/definition/workflow.md`, `.cooper/definition/tech-stack.md` MUST be updated to record VitePress under **Documentation & Static Site Generation** before installing the package or writing site code.

## Content & Voice Enforcement (`speak-like-me`)
All Markdown files under `docs/` must adhere to the twoBoots `speak-like-me` voice:
- Direct, pragmatic, and radically concise.
- Australian English (`-ise` spelling such as `optimise`, `initialise`, `normalise`, `categorise`, `behaviour`) in prose; exact TypeScript identifiers retained in code blocks.
- Zero em-dashes (`\u2014`). Use standard hyphens (`-`), colons, or separate sentences.
- Zero kill-list corporate/marketing phrases (`single pane of glass`, `revolutionize`, `revolutionise`, `supercharge`, `seamless`, `seamlessly`, `flawlessly`, `gracefully`, `at this point in time`, `in today's reality`).
- Every API and framework guide includes copy-pasteable TypeScript examples matching `@twoBoots/scribe` exports.

To keep this enforced over time, a Vitest suite (`tests/docs.test.ts` or `docs/__tests__/docs.test.ts` included in Vitest discovery) will validate:
1. All required docs pages exist and are wired into `docs/.vitepress/config.ts` navigation/sidebar.
2. Zero em-dashes (`\u2014`) and zero kill-list phrases across all `docs/**/*.md` files.
3. No broken relative Markdown links across `docs/**/*.md`.
4. `package.json` defines `docs:dev`, `docs:build`, and `docs:preview`.
5. `.github/workflows/docs.yml` targets GitHub Pages with the required permissions (`contents: read`, `pages: write`, `id-token: write`) and deploys `docs/.vitepress/dist`.

## Interactive Demo Design (`ScribeDemo.vue` & `docs/demo.md`)
- `ScribeDemo.vue` is a lightweight client-only Vue SFC rendered inside `docs/demo.md` (wrapped in `<ClientOnly>` for SSR safety during `vitepress build`).
- Supports two modes:
  1. **Simulated mode (default)**: Uses a custom `runtimeFactory` and `micCaptureFactory` injected into `createScribe` (reusing the real core state machine from `src/core/scribe.ts`) so visitors can step through `idle -> loading (with progress) -> ready -> listening (partial + final transcript) -> ready` without needing hosted TinyASR binary weights.
  2. **Live URL mode**: Lets developers supply their own `wasmUrl`, `modelUrl`, and optional `workerUrl` to run live microphone capture or audio file transcription in the browser.
- `docs/demo.md` also links to the repository source and explains how to run the local dev preview via `npm run docs:dev`.

## Package Scripts & Ignore Rules
- `package.json` scripts:
  - `"docs:dev": "vitepress dev docs"`
  - `"docs:build": "vitepress build docs"`
  - `"docs:preview": "vitepress preview docs"`
- `.gitignore` additions:
  - `docs/.vitepress/cache/`
  - `docs/.vitepress/dist/`

## GitHub Pages Deployment Workflow (`.github/workflows/docs.yml`)
- Triggers:
  - `push` to `main` (builds and deploys to GitHub Pages).
  - `workflow_dispatch` (manual deploy).
  - `pull_request` (runs build verification without deploying).
- Concurrency group `"pages"` with `cancel-in-progress: false`.
- Permissions: `contents: read`, `pages: write`, `id-token: write`.
- Build job:
  - `actions/checkout@v4`
  - `actions/setup-node@v4` (Node 22, npm cache)
  - `npm ci`
  - `npm run build` (ensures library types/dist are valid)
  - `npm run docs:build`
  - `actions/configure-pages@v5`
  - `actions/upload-pages-artifact@v3` with `path: docs/.vitepress/dist` (on `push` to `main` or `workflow_dispatch`)
- Deploy job (`needs: build`, gated to `github.event_name != 'pull_request'`):
  - `environment: name: github-pages, url: ${{ steps.deployment.outputs.page_url }}`
  - `actions/deploy-pages@v4`

## Reuse Check
1. **Interactive Demo State Machine (`docs/components/ScribeDemo.vue`)**:
   - **Codebase**: `createScribe` from `src/core/scribe.ts` already implements the full state machine, progress tracking, subscriber notifications, and `runtimeFactory`/`micCaptureFactory` dependency injection. We reuse `createScribe` directly instead of re-implementing state transitions in the Vue component.
   - **Preferred libraries (`tech-stack.md`)**: Empty; skipped.
   - **Declared dependencies (`package.json`)**: None provide a documentation site generator or Vue SFC compiler; adding `vitepress` (which bundles Vue 3) is recorded as a tech-stack change.
2. **Documentation Validation Helpers (`docs/__tests__/docs.test.ts` or helper module)**:
   - **Codebase**: No existing Markdown/docs validator exists in `src/`.
   - **Preferred libraries (`tech-stack.md`)**: Empty; skipped.
   - **Declared dependencies (`package.json`)**: `vitest` and Node.js built-in `node:fs`/`node:path` are already declared/available and suffice for file scanning, voice/kill-list assertions, and link validation without adding extra markdown-lint dependencies. VitePress itself handles dead-link verification during `npm run docs:build`.
