# Spec Delta: Scribe Core (`scribe-core`)

### Live Microphone Streaming
+ - GIVEN an active listening session where the runtime emits typed streaming events (`partial`, `commit`, `replace`, `final`)
+   WHEN each event arrives via `onEvent`
+   THEN the controller appends a timestamped `ScribeTranscriptEvent` (with monotonic `id`, `kind`, `source`, `text`, optional `segments`, and `timestampMs`) to `state.events`, updates `transcript` and `segments` incrementally on `commit` and `replace`, updates `partialTranscript` on `partial`, and notifies all subscribers.

### Environment Safety, State & Cleanup
+ - GIVEN a controller with recorded `state.events`
+   WHEN `reset()` is called
+   THEN `state.events` is cleared to an empty array alongside `partialTranscript`, `transcript`, `segments`, and `error`.
