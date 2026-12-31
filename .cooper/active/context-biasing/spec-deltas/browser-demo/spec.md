# Spec Delta: Browser Demo Playground (`browser-demo`)

## Requirements

### Live Microphone Recording
+ - GIVEN the browser playground renders a collapsible Context Biasing panel
+   WHEN the user enters `title`, `description`, `caption`, or `score` and applies or clears context (before or during an active listening session)
+   THEN the playground normalises the input via `demo/src/context-biasing.ts`, invokes `controller.setContext(...)`, and displays the active biasing summary without restarting microphone capture.
