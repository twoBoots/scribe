# Proposal: React Adapter (`useScribe`)

## Problem Statement
Scribe currently provides a framework-agnostic browser speech-to-text core (`createScribe`) exported from `@twoBoots/scribe` and `@twoBoots/scribe/core`. React 18 and 19 applications using Scribe must manually wire up `useSyncExternalStore`, manage `ScribeController` instance lifetimes across re-renders and React `<StrictMode>` double-invocation, provide SSR-safe server snapshots, memoize action callbacks, and guarantee `destroy()` cleanup on unmount to prevent leaked microphone tracks or Web Workers.

## Proposed Solution
Introduce an idiomatic React 18/19 adapter exported from `@twoBoots/scribe/react` (`src/react/`) centered on the `useScribe(options)` hook:

- **External Store Subscription**: Subscribe to the underlying `createScribe(options)` controller via React's `useSyncExternalStore` with a cached, SSR-safe `getServerSnapshot`.
- **Flat Reactive State**: Expose flat reactive properties (`status`, `isReady`, `isListening`, `isLoading`, `progress`, `partialTranscript`, `transcript`, `segments`, `error`) directly on the hook return object.
- **Stable Action Callbacks**: Expose referentially stable `useCallback`-wrapped methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`) that delegate to the active controller.
- **StrictMode-Safe Lifecycle Cleanup**: Clean up the controller via `destroy()` in `useEffect` on unmount while ensuring React 18/19 `<StrictMode>` mount -> cleanup -> remount cycles seamlessly recover with a fresh, usable controller.
- **Tree-Shakeable Packaging**: Configure `react` as an optional `peerDependency` (`>=18.0.0`) in `package.json`, expose the `./react` subpath entrypoint in `package.json` and `tsdown.config.ts`, and externalize `react` during bundling so non-React consumers incur zero React overhead.

## User Benefit
- React developers gain a drop-in, strictly typed `useScribe(options)` hook that matches Scribe's cross-framework mental model without manual store plumbing.
- Automatic unmount cleanup eliminates orphaned media streams, audio contexts, and Web Workers.
- Built-in `getServerSnapshot` support ensures safe rendering in Next.js, Remix, and other SSR/RSC frameworks.
- Optional peer dependency and dedicated `./react` entrypoint preserve zero-dependency ergonomics for core, Vue, and Svelte users.

## Scope Boundaries

### In Scope
- `src/react/use-scribe.ts` implementing `useScribe(options)` and its TypeScript interfaces (`UseScribeOptions`, `UseScribeReturn`).
- `src/react/index.ts` barrel entrypoint exporting `useScribe` and relevant types.
- `package.json` updates for `./react` export, optional `react` peerDependency, and React test/typecheck devDependencies.
- `tsdown.config.ts` updates to build `dist/react/index.mjs` + `dist/react/index.d.mts` with `react` externalized.
- Comprehensive Vitest unit tests covering state reactivity, callback stability, StrictMode unmount/remount, SSR rendering, and error propagation with >80% coverage.

### Out of Scope
- Changes to `src/core/` runtime, audio capture, or asset loader behavior.
- Vue (`@twoBoots/scribe/vue`) or Svelte (`@twoBoots/scribe/svelte`) adapters.
- Prebuilt React UI components (buttons, waveforms, transcript views).
- Reactive re-initialization when `options` change dynamically after mount (consumers needing a new model/URL configuration can key the component or create a new instance).
