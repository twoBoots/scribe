# Specification: Svelte Adapter (`svelte-adapter`)

## Overview
Defines the idiomatic Svelte 4 and Svelte 5 reactive adapter (`useScribe`) exported from `@twoBoots/scribe/svelte`, wrapping `createScribe` in a Svelte `Readable<ScribeState>` store with bound lifecycle methods, automatic component teardown, SSR safety, and optional peer dependency packaging.

## Requirements

### Svelte Readable Store Contract
- GIVEN a `useScribe(options)` store instance
  WHEN a subscriber registers via `subscribe(run)`
  THEN `run` is invoked synchronously with the current `ScribeState` snapshot and an unsubscribe function is returned.

- GIVEN one or more active subscribers registered via `subscribe(run)`
  WHEN the underlying Scribe controller transitions state (such as `loading`, `ready`, `listening`, `transcribing`, `error`, or transcript updates)
  THEN every active subscriber is notified with the updated `ScribeState` snapshot.

- GIVEN an active subscriber that invokes its returned unsubscribe function
  WHEN subsequent state transitions occur on the controller
  THEN the unsubscribed callback is no longer invoked while remaining subscribers continue receiving updates.

### Bound Lifecycle Methods
- GIVEN a `useScribe(options)` store instance
  WHEN `load(signal?)`, `start()`, `stop()`, `transcribe(audio)`, `reset()`, or `destroy()` are invoked (directly or after destructuring)
  THEN each method delegates to the underlying `ScribeController` instance, preserves argument forwarding and return values, and propagates state updates to store subscribers.

- GIVEN a `useScribe(options)` store instance
  WHEN `setContext(context)`, `start({ context })`, or `transcribe(audio, { context })` is invoked (directly or after destructuring)
  THEN each method delegates to the underlying `ScribeController` instance and preserves argument forwarding and return values.

### Component Lifecycle & Teardown
- GIVEN `useScribe(options)` is called during Svelte component initialization where `onDestroy` is available
  WHEN the component unmounts and Svelte executes the `onDestroy` callback
  THEN the underlying Scribe controller is destroyed, releasing active microphone capture, aborting in-flight loads, and disposing the runtime without unhandled promise rejections.

- GIVEN `useScribe(options)` is called during Svelte component initialization and `destroy()` is called manually before unmount
  WHEN the component later unmounts and executes the `onDestroy` callback
  THEN teardown completes idempotently without throwing errors.

- GIVEN `useScribe(options)` is called outside Svelte component initialization where `onDestroy` throws
  WHEN `useScribe(options)` executes
  THEN the error is caught safely and a fully functional store is returned for manual lifecycle management via `destroy()`.

### SSR Safety & Packaging
- GIVEN a non-browser or server-side rendering (SSR) environment without `window`, `Worker`, or `navigator.mediaDevices`
  WHEN `@twoBoots/scribe/svelte` is imported and `useScribe(options)` is invoked
  THEN initialization succeeds in `idle` state without throwing reference errors, `subscribe(run)` immediately delivers the `idle` state, and browser-dependent operations surface typed `ScribeError` instances from `scribe-core`.

- GIVEN the `@twoBoots/scribe` package configuration and build output
  WHEN consumers import from `@twoBoots/scribe/svelte`
  THEN `svelte` is declared as an optional peer dependency (`^4.0.0 || ^5.0.0`), the `./svelte` subpath export resolves ESM and TypeScript declarations, and `svelte` imports remain externalized from the bundled output.
