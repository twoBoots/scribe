# Specification: React Adapter (`react-adapter`)

## Overview
Defines the idiomatic React 18/19 hook (`useScribe`) exported from `@twoBoots/scribe/react`, wrapping `createScribe` with `useSyncExternalStore`, SSR-safe server snapshots, stable action callbacks, and StrictMode-safe unmount cleanup.

## Requirements

### Hook Initialization & Reactive State
- GIVEN a React component calling `useScribe(options)` on initial render
  WHEN no lifecycle action has been invoked yet
  THEN the hook returns flat idle state (`status: 'idle'`, `isReady: false`, `isListening: false`, `isLoading: false`, `progress: null`, `partialTranscript: ''`, `transcript: ''`, `segments: []`, `error: null`) alongside action methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`).

- GIVEN a mounted component using `useScribe(options)`
  WHEN the underlying `ScribeController` emits state transitions (such as `loading` with `progress`, `ready`, `listening` with `partialTranscript`, `transcribing`, final `transcript` and `segments`, or `error`)
  THEN the component re-renders via `useSyncExternalStore` with the updated flat state fields without tearing or infinite render loops.

### Stable Action Methods
- GIVEN a mounted component using `useScribe(options)` that re-renders due to state updates or parent re-renders
  WHEN comparing the identities of `load`, `start`, `stop`, `transcribe`, `reset`, and `destroy` across renders
  THEN every action method preserves referential stability (`===`) and delegates directly to the active `ScribeController`.

- GIVEN a mounted component using `useScribe(options)` that re-renders
  WHEN comparing the identity of `setContext` across renders or invoking `setContext(context)`, `start({ context })`, or `transcribe(audio, { context })`
  THEN `setContext` preserves referential stability (`===`) and delegates directly to the active `ScribeController`.

- GIVEN a mounted component using `useScribe(options)`
  WHEN `reset()` is invoked after transcripts or errors have been recorded
  THEN `partialTranscript`, `transcript`, `segments`, and `error` clear in the rendered state while keeping the loaded model ready.

- GIVEN a mounted component using `useScribe(options)`
  WHEN `destroy()` is called explicitly by the consumer
  THEN the active controller is destroyed and subsequent lifecycle calls (`load`, `start`, `stop`, `transcribe`) on that mounted hook reject with `ScribeError` code `INVALID_STATE`.

### Unmount Cleanup & React StrictMode Safety
- GIVEN a mounted component using `useScribe(options)` with an active or loaded controller
  WHEN the component unmounts
  THEN `destroy()` is invoked automatically in `useEffect` cleanup so active microphone capture, in-flight asset loads, and workers are released.

- GIVEN a component using `useScribe(options)` rendered inside React `<StrictMode>`
  WHEN React performs its mount, simulated unmount cleanup, and remount cycle
  THEN the initial controller is disposed during simulated cleanup and the remounted component operates against a fresh, active controller that accepts `load()`, `start()`, `stop()`, and `transcribe()` without throwing `INVALID_STATE`.

### SSR Safety
- GIVEN a server-side rendering environment without browser globals (`window`, `navigator.mediaDevices`, or `Worker`)
  WHEN a component using `useScribe(options)` is rendered with React server rendering (`renderToString`)
  THEN `useSyncExternalStore` uses a cached `getServerSnapshot` returning idle state without instantiating browser runtimes or throwing errors.

### Package Entrypoint & Optional Peer Dependency
- GIVEN consumers installing `@twoBoots/scribe`
  WHEN inspecting package metadata and build artifacts
  THEN `react` (`>=18.0.0`) is declared as an optional peer dependency, `@twoBoots/scribe/react` resolves to ESM and TypeScript declaration files, and `react` is externalized from the built bundle.
