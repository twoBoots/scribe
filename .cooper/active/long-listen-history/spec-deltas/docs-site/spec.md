# Spec Delta: Documentation Site (`docs-site`)

### Interactive Demo
+ - GIVEN a visitor running a long listening session in the Interactive Demo (simulated or live mode)
+   WHEN sentences are committed by VAD or rewritten by the model during the session
+   THEN Clean mode displays a chronological history of completed sentences as they arrive with the active live partial pinned below.

+ - GIVEN a visitor toggles Full mode in the Interactive Demo
+   WHEN transcription events arrive or have already been recorded in the session
+   THEN the demo displays an interleaved timeline of all model and VAD events (`partial`, `commit`, `replace`, `final`) with distinct event badges, source labels, timestamps, and incomplete or superseded partial transcripts.
