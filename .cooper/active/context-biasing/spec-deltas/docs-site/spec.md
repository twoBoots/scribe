# Spec Delta: Documentation Site (`docs-site`)

## Requirements

### Site Build & Navigation
+ - GIVEN a visitor navigating the documentation site
+   WHEN the sidebar is rendered
+   THEN a direct link exists for Context Biasing under the Guide section.

### Required Content Coverage
+ - GIVEN a developer reading the Context Biasing guide
+   WHEN they configure domain terminology or brand names
+   THEN the guide documents TinyASR's three context slots (`title`, `description`, `caption`), automatic BPE single-piece word filtering, `score` biasing strength (default `1.5`), clearing with `null`, live mid-session updates via `setContext`, and per-call overrides on `start` and `transcribe`.
+
+ - GIVEN a developer reading the Core API reference
+   WHEN they inspect `createScribe`
+   THEN `ScribeContext`, `ScribeStartOptions`, `ScribeTranscribeOptions`, `ScribeOptions.context`, and `setContext` are documented with accurate TypeScript signatures.

### Interactive Demo
+ - GIVEN a visitor opening the Interactive Demo
+   WHEN they expand the Context Biasing panel and enter `title`, `description`, `caption`, or `score`
+   THEN they can apply or clear context biasing before starting a session or live mid-session while listening.
