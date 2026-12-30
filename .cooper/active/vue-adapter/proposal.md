# Proposal: Vue 3 Adapter (`useScribe`)

## Summary
Introduce an idiomatic Vue 3 Composition API adapter (`useScribe`) exported from `@twoBoots/scribe/vue` (`src/vue/`). The composable wraps the framework-agnostic `createScribe(options)` core controller, exposing read-only reactive refs for all Scribe state fields, destructurable bound lifecycle methods, and automatic resource cleanup on Vue effect-scope disposal.

## Rationale & User Benefit
- **Idiomatic Vue 3 Ergonomics**: Vue developers can consume on-device TinyASR speech-to-text directly inside `<script setup>`, composables, or Pinia stores without manually subscribing to `createScribe`, synchronizing refs, or wiring teardown hooks.
- **Leak-Free Lifecycle Management**: Automatically invoking `destroy()` when the owning Vue component or effect scope is disposed prevents orphaned microphone media streams, `AudioContext` instances, and TinyASR Web Workers.
- **Minimal Bundle Overhead**: Exposing `@twoBoots/scribe/vue` as a dedicated entrypoint with `vue` declared as an optional peer dependency (and externalized in the bundle) keeps the core package framework-free while allowing tree-shakeable adoption in Vue apps.
- **SSR & Type Safety**: Safe to call during server-side rendering (no eager access to browser-only globals) and strictly typed with exported TypeScript interfaces.

## Scope

### In Scope
- `src/vue/use-scribe.ts`: `useScribe(options)` composable wrapping `createScribe(options)` with `shallowRef` / `readonly` state refs (`status`, `isReady`, `isListening`, `isLoading`, `progress`, `partialTranscript`, `transcript`, `segments`, `error`) and bound methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`).
- Automatic cleanup via `getCurrentScope()` and `onScopeDispose()` when invoked inside an active Vue effect scope.
- `src/vue/index.ts`: Barrel entrypoint exporting `useScribe` and relevant TypeScript types.
- Package & bundler configuration:
  - Add `./vue` entrypoint to `package.json` `exports` and `tsdown.config.ts`.
  - Declare `vue` as an optional `peerDependency` (with `peerDependenciesMeta.vue.optional = true`) and `devDependency` in `package.json`.
  - Externalize `vue` in `tsdown.config.ts`.
- Unit tests in Vitest covering reactive transitions, destructured method calls, scope teardown, standalone usage, SSR safety, and >80% code coverage.

### Out of Scope
- React and Svelte adapters (handled in separate tracks).
- Pre-built Vue UI components or SFCs (`.vue` files).
- Changes to `scribe-core` runtime, audio capture, or asset caching behavior.
