# Context Biasing

TinyASR supports runtime context biasing to improve recognition of rare proper nouns, brand names, and domain terms without retraining or editing the model vocabulary.

## How TinyASR Context Biasing Works

TinyASR accepts three plain-text context slots plus an optional biasing strength:

```ts
export interface ScribeContext {
  title?: string;
  description?: string;
  caption?: string;
  score?: number;
}
```

- `title`: High-signal names, brands, or headings (for example `"twoBoots Scribe, TinyASR"`).
- `description`: Longer domain glossaries, product notes, or meeting agendas.
- `caption`: Short contextual prompts or surrounding screen text.
- `score`: Log-probability boost applied to biased tokens. Omit `score` (or pass `<= 0`) to use TinyASR's default of `1.5`. Higher values push harder toward listed terms; excessive values can cause false positives on unrelated speech.

### Automatic BPE Single-Piece Filtering

You do not need to manually strip stop words from `title`, `description`, or `caption`. TinyASR tokenises each slot with the model's BPE vocabulary and automatically filters out common words that map to a single BPE piece. Only rare and multi-piece words (such as brand names, acronyms, and technical jargon) receive the biasing boost.

## Configuring Default Context

Pass `context` in `createScribe` (or `useScribe` in Vue, React, and Svelte) to apply default biasing to every `start()` and `transcribe()` call:

```ts
import { createScribe } from "@twoBoots/scribe";

const scribe = createScribe({
  wasmUrl: "/assets/tinyasr.wasm",
  modelUrl: "/assets/en-es-it-pt.tzf.gz",
  vadUrl: "/assets/silero_vad.onnx.gz",
  language: "en",
  context: {
    title: "twoBoots Scribe, Cooper SDD",
    description: "Browser-side TinyASR WebAssembly transcription with Silero VAD.",
    score: 1.8,
  },
});
```

## Live Mid-Session Updates (`setContext`)

Call `setContext(context)` at any time to update biasing:

- While `"listening"`, Scribe forwards the update straight to the active TinyASR WASM session (`tinyasr_session_set_context`) without stopping or restarting microphone capture.
- While `"idle"` or `"ready"`, Scribe stores the updated context for subsequent `start()` and `transcribe()` calls.
- Pass `null` to clear active context biasing.

```ts
// Update biasing live while the microphone stays open
await scribe.setContext({
  title: "Troop worktrees, VitePress",
  caption: "Release readiness review",
  score: 2.0,
});

// Clear biasing mid-session
await scribe.setContext(null);
```

Calling `setContext()` on a destroyed controller rejects with `ScribeError` (`INVALID_STATE`).

## Per-Call Overrides (`start` and `transcribe`)

Override the controller's active context for a single live stream or file transcription without mutating the stored default:

```ts
// Override for one live session
await scribe.start({
  context: {
    title: "Kubernetes, OpenTelemetry",
    score: 1.75,
  },
});

// Disable biasing for a single file transcription
const result = await scribe.transcribe(audioBlob, { context: null });
```

If `options.context` is omitted, `start()` and `transcribe()` fall back to the controller's active context (set via `ScribeOptions.context` or `setContext()`).

## Framework Adapters

The Vue (`@twoBoots/scribe/vue`), React (`@twoBoots/scribe/react`), and Svelte (`@twoBoots/scribe/svelte`) adapters expose `setContext`, `start(options?)`, and `transcribe(audio, options?)` directly on `useScribe`, and re-export `ScribeContext`, `ScribeStartOptions`, and `ScribeTranscribeOptions`.
