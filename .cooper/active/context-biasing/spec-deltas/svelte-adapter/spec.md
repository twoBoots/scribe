# Spec Delta: Svelte Adapter (`svelte-adapter`)

## Requirements

### Bound Lifecycle Methods
+ - GIVEN a `useScribe(options)` store instance
+   WHEN `setContext(context)`, `start({ context })`, or `transcribe(audio, { context })` is invoked (directly or after destructuring)
+   THEN each method delegates to the underlying `ScribeController` instance and preserves argument forwarding and return values.
