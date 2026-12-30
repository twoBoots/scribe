# Proposal: VitePress Documentation Site (`docs-site`)

## Summary
Add a VitePress documentation site under `docs/` for `@twoBoots/scribe` (`useScribe`) with automated GitHub Pages deployment at `/scribe/` via `.github/workflows/docs.yml`.

## Problem & Intent
`@twoBoots/scribe` currently has no public documentation site. Developers adopting `createScribe` or the `useScribe` framework adapters need a single reference for installation, TinyASR WASM and model hosting, browser Cache API behaviour, framework-specific usage (Vue, React, Svelte), typed error handling, and an interactive browser demo.

How might we ship a fast, version-controlled documentation site that deploys automatically on `main` and stays aligned with `@twoBoots/scribe` APIs?

## Scope Guardrails

### In-Scope
- VitePress site configuration under `docs/.vitepress/config.ts` with `base: "/scribe/"`, clean sidebar/navigation, and dead-link checking enabled (`ignoreDeadLinks: false`).
- Core documentation pages written strictly in the twoBoots `speak-like-me` voice (direct, pragmatic, radically concise, Australian English `-ise` spelling, zero em-dashes, no marketing fluff, copy-pasteable TypeScript examples):
  - Landing page (`docs/index.md`)
  - Getting Started (`docs/guide/getting-started.md`)
  - Core API (`createScribe`, `ScribeOptions`, `ScribeState`, lifecycle methods) (`docs/api/core.md`)
  - TinyASR WASM & Model Hosting and Caching (`docs/guide/assets-and-caching.md`)
  - Framework Guides for Vue, React, and Svelte `useScribe` (`docs/guides/vue.md`, `docs/guides/react.md`, `docs/guides/svelte.md`)
  - Error Codes & Troubleshooting covering all `ScribeErrorCode` values (`docs/reference/errors.md`)
  - Interactive Demo page (`docs/demo.md`) with an embedded Vue demo component and link to standalone demo assets/sandbox.
- Automated voice and content linting tests (Vitest) verifying zero em-dashes, no kill-list marketing fluff, valid internal links, and required documentation pages.
- Package scripts in `package.json` (`docs:dev`, `docs:build`, `docs:preview`) and `.gitignore` entries for VitePress cache/dist outputs.
- Tech-stack update in `.cooper/definition/tech-stack.md` documenting VitePress as the documentation generator.
- GitHub Actions workflow `.github/workflows/docs.yml` deploying built static output (`docs/.vitepress/dist`) to GitHub Pages on pushes to `main` (plus build verification on pull requests touching `docs/`).

### Out-of-Scope
- Hosting or bundling TinyASR binary weights (`.wasm` or `.bin` model files) inside the Git repository or GitHub Pages artifact.
- Auto-generated TypeDoc API dumps; API documentation is hand-authored to keep prose concise and copy-pasteable.
- Multi-language (i18n) documentation translations.
