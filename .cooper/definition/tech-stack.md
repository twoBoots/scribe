# Technology Stack Definition

## Primary Languages & Runtime
- **Language**: TypeScript (strict mode, ESM-first)
- **Runtime / Engine**: Browser Web APIs (Web Audio / MediaDevices / Web Workers / WebAssembly / WebGPU where supported); Node.js LTS for tooling and testing

## Architecture & Frameworks
- **Application Architecture**: Multi-entrypoint TypeScript library — framework-agnostic core with thin, idiomatic framework adapters (`useScribe`)
- **Target Frameworks**: Vue, React, Svelte (as optional peer dependencies)
- **ASR Model**: Telegram TinyASR (client-side browser inference)

## Preferred Libraries
*Optional — list preferred libraries by concern for Reuse Before Building. When empty, the preferred-libraries lookup step is skipped.*

## Testing & Quality Control
- **Test Runner / Framework**: Vitest
- **Coverage Target**: >80% code coverage across all modules
- **Linter & Formatter**: Oxc (`oxlint`, `oxfmt`)

## Build & CI/CD
- **Package Manager**: npm
- **Bundler**: tsdown (Rolldown/Oxc-powered multi-entry ESM + `.d.ts`)
- **CI System**: GitHub Actions

## Documentation & Static Site Generation
- **Static Site Generator**: VitePress (Vue 3 + Vite static documentation site under `docs/`, deployed to GitHub Pages)
