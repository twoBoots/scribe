# Spec Delta: Browser Demo Playground (`browser-demo`)

### Download Progress & Cache Status
+ - GIVEN the browser playground finishes loading TinyASR assets (`isReady: true`)
+   WHEN the controls render
+   THEN the Load assets button is hidden, and it reappears whenever configuration changes or the cache is cleared.

+ - GIVEN the browser playground renders per-asset status indicators for WASM, Model, and VAD
+   WHEN assets transition across `idle`, `loading`, `loaded`, `error`, or `skipped` (when `vadUrl` is blank)
+   THEN each indicator displays its corresponding colour state and concise status label.
