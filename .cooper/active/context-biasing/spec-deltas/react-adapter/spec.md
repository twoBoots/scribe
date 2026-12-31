# Spec Delta: React Adapter (`react-adapter`)

## Requirements

### Stable Action Methods
+ - GIVEN a mounted component using `useScribe(options)` that re-renders
+   WHEN comparing the identity of `setContext` across renders or invoking `setContext(context)`, `start({ context })`, or `transcribe(audio, { context })`
+   THEN `setContext` preserves referential stability (`===`) and delegates directly to the active `ScribeController`.
