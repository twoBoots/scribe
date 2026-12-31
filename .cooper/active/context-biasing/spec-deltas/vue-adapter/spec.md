# Spec Delta: Vue 3 Adapter (`vue-adapter`)

## Requirements

### Bound Lifecycle Methods
+ - GIVEN an initialized `useScribe` instance
+   WHEN `setContext(context)`, `start({ context })`, or `transcribe(audio, { context })` is invoked (directly or after destructuring)
+   THEN it delegates directly to the underlying `ScribeController` with identical arguments, return values, and error semantics.
