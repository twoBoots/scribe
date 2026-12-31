# Spec Delta: Browser Demo Playground (`browser-demo`)

### Live Microphone Recording
+ - GIVEN a long listening session in the browser playground (live or offline mock mode)
+   WHEN VAD commits sentences or the model emits rewrites mid-session
+   THEN Clean mode renders a chronological history of completed sentences with the live partial transcript shown separately.

+ - GIVEN the user enables the Full events mode toggle in the browser playground
+   WHEN transcription events are recorded during a session
+   THEN an interleaved timeline renders every `partial`, `commit`, `replace`, and `final` event with colour-coded badges, model/VAD source tags, and relative timestamps.
