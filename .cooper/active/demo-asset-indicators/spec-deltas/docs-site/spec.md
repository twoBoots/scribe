# Spec Delta: Documentation Site (`docs-site`)

### Interactive Demo
+ - GIVEN the Interactive Demo is in live or simulated mode and the model finishes loading (`isReady: true`)
+   WHEN the demo renders its action controls
+   THEN the Load Model button is hidden so only active transcription and reset controls remain visible.

+ - GIVEN the Interactive Demo has loaded a model and the visitor edits `wasmUrl`, `modelUrl`, `vadUrl`, or switches mode
+   WHEN the controller rebuilds in `idle` state
+   THEN the Load Model button reappears and all asset indicators reset to their initial state.

+ - GIVEN the Interactive Demo displays WASM, Model, and VAD load indicators
+   WHEN asset loading progresses from `idle` through `loading` to `loaded` (or fails with an error, or `vadUrl` is blank)
+   THEN each indicator updates its visual state (`idle`, `loading`, `loaded`, `error`, or `skipped`) with distinct colour styling and readable status text.
