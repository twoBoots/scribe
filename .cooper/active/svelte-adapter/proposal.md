# Proposal: Svelte Adapter (`useScribe`)

## Problem Statement
Scribe currently provides a framework-agnostic core (`createScribe`) exported from `@twoBoots/scribe` and `@twoBoots/scribe/core`. While Svelte developers can wire `createScribe` manually, doing so requires boilerplate on every component: wrapping `subscribe` to satisfy Svelte's store contract (which requires immediate synchronous emission of the current state on subscribe), binding lifecycle methods, guarding against SSR environments, and remembering to tear down audio capture and worker runtimes in `onDestroy`.

## Proposed Solution
Introduce an idiomatic Svelte 4 and Svelte 5 reactive adapter, `useScribe(options)`, exported from a dedicated tree-shakeable entrypoint `@twoBoots/scribe/svelte` (`src/svelte/`).

`useScribe(options)` wraps `createScribe(options)` and returns a `SvelteScribeStore` that:
- Implements Svelte's `Readable<ScribeState>` store contract (`subscribe(run)` emits the current `ScribeState` synchronously upon subscription, forwards subsequent core state transitions, and returns an unsubscribe function), enabling native `$scribe` auto-subscription in both Svelte 4 and Svelte 5 as well as Svelte 5 runes interoperability (including `fromStore`).
- Exposes bound lifecycle methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`) directly on the returned store object for ergonomic component usage.
- Registers automatic cleanup via Svelte's `onDestroy` when invoked inside component initialization, while falling back safely without throwing when invoked outside a Svelte component context (such as module-level stores, standalone utilities, or unit tests).
- Remains SSR-safe and zero-side-effect on import, with `svelte` declared as an optional peer dependency and externalized from the bundle.

## User Benefits
- **Zero-boilerplate Svelte ergonomics**: Use `$scribe.status`, `$scribe.transcript`, `$scribe.partialTranscript`, and `$scribe.isListening` directly in Svelte templates and reactive statements/runes.
- **Svelte 4 & 5 compatibility**: Relying on the standard `Readable<ScribeState>` contract guarantees first-class compatibility across Svelte 4 and Svelte 5 without locking consumers to a single major version.
- **Leak-free lifecycle management**: Active microphone streams, in-flight asset downloads, and TinyASR worker runtimes are automatically disposed when the owning component unmounts.
- **Tree-shakeable & optional**: Consumers using Vue, React, or vanilla core do not pull in Svelte or adapter code.

## Scope Boundaries

### In Scope
- `src/svelte/use-scribe.ts` implementing `useScribe(options)` and `SvelteScribeStore` / `UseScribeOptions` types.
- `src/svelte/index.ts` barrel exporting `useScribe`, adapter types, and relevant core types for convenience.
- `package.json` updates: `./svelte` subpath export, optional `svelte` peer dependency (`^4.0.0 || ^5.0.0`), `peerDependenciesMeta`, and `svelte` devDependency for typechecking and testing.
- `tsdown.config.ts` updates: `svelte/index` entrypoint and externalizing `svelte` / `svelte/*`.
- Comprehensive Vitest unit tests covering Svelte store contract compliance, lifecycle method delegation, component teardown via `onDestroy`, outside-component fallback, SSR safety, and >80% coverage across all metrics.

### Out of Scope
- Svelte UI components (e.g. pre-built microphone buttons or waveform visualizers).
- Changes to `scribe-core` behavior or core runtime internals.
- Vue or React adapters (planned in separate tracks).
