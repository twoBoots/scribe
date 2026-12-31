# Specification: Vue 3 Adapter (`vue-adapter`)

## Overview
Defines the idiomatic Vue 3 composable (`useScribe`) exported from `@twoBoots/scribe/vue`, wrapping `createScribe` with read-only reactive state refs, destructurable lifecycle methods, automatic effect-scope cleanup, and SSR safety.

## Requirements

### Composable Initialization & Reactive State
- GIVEN valid `ScribeOptions`
  WHEN `useScribe(options)` is called
  THEN it returns read-only reactive refs (`status`, `isReady`, `isListening`, `isLoading`, `progress`, `partialTranscript`, `transcript`, `segments`, `error`) initialized from the underlying controller's initial state (`status: 'idle'`, `isReady: false`, `isListening: false`, `isLoading: false`, `progress: null`, `partialTranscript: ''`, `transcript: ''`, `segments: []`, `error: null`).

- GIVEN an initialized `useScribe` instance
  WHEN the underlying controller transitions through `loading` (with download progress), `ready`, `listening` (with partial and final transcripts and segments), `transcribing`, `error`, or `reset`
  THEN every corresponding reactive ref updates immediately to reflect the latest `ScribeState` snapshot and triggers Vue reactive effects/watchers.

- GIVEN the reactive state refs returned by `useScribe`
  WHEN a consumer attempts to mutate a ref value directly
  THEN the ref is read-only and rejects direct external mutation in Vue's reactivity system.

### Bound Lifecycle Methods
- GIVEN an initialized `useScribe` instance whose methods (`load`, `start`, `stop`, `transcribe`, `reset`, `destroy`) are destructured
  WHEN any destructured method is invoked
  THEN it delegates directly to the underlying `ScribeController` with identical arguments, return values, and error semantics.

- GIVEN an initialized `useScribe` instance
  WHEN `setContext(context)`, `start({ context })`, or `transcribe(audio, { context })` is invoked (directly or after destructuring)
  THEN it delegates directly to the underlying `ScribeController` with identical arguments, return values, and error semantics.

### Automatic Scope Teardown & Manual Cleanup
- GIVEN `useScribe(options)` is called inside an active Vue effect scope (such as a component `setup()` or `effectScope()`)
  WHEN the effect scope is disposed
  THEN the Vue state subscription is removed and `destroy()` is automatically invoked on the underlying controller so active microphone capture, in-flight loads, and Web Workers are cleaned up.

- GIVEN `useScribe(options)` is called outside an active Vue effect scope
  WHEN initialization runs
  THEN it succeeds without emitting Vue scope-disposal warnings or throwing, and the caller can invoke `destroy()` manually to unsubscribe and release resources.

- GIVEN a `useScribe` instance where `destroy()` has already been called (manually or via scope disposal)
  WHEN `destroy()` is called again
  THEN the call resolves cleanly as a no-op without throwing.

### SSR & Environment Safety
- GIVEN a non-browser or server-side rendering (SSR) environment without `window`, `Worker`, or `navigator.mediaDevices`
  WHEN `useScribe(options)` is called
  THEN initialization succeeds without accessing browser-only globals or throwing reference errors.

- GIVEN a `useScribe` instance in an unsupported environment
  WHEN a browser-dependent lifecycle operation such as `start()` is invoked without custom factories
  THEN the `error` ref updates to a typed `ScribeError` with code `UNSUPPORTED_ENVIRONMENT`, `status` becomes `'error'`, and the returned promise rejects with that error.

### Package Entrypoint & Bundling
- GIVEN a consumer importing from `@twoBoots/scribe/vue`
  WHEN the package is built and resolved as ESM with TypeScript declarations
  THEN `useScribe` and its TypeScript types are exported from the `./vue` entrypoint, `vue` is declared as an optional peer dependency, and `vue` remains external to the built output bundle.
