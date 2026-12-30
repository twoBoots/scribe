# Error Codes & Troubleshooting

Every failure surfaced by `@twoBoots/scribe` is an instance of `ScribeError` with a typed `code: ScribeErrorCode` and optional underlying `cause`.

## Inspecting Errors

Use the `isScribeError` type guard to narrow caught exceptions or `state.error`:

```ts
import { createScribe, isScribeError, type ScribeErrorCode } from "@twoBoots/scribe";

function handleScribeError(error: unknown): void {
  if (!isScribeError(error)) {
    throw error;
  }

  const messages: Record<ScribeErrorCode, string> = {
    UNSUPPORTED_ENVIRONMENT: "This browser does not support on-device speech recognition.",
    PERMISSION_DENIED: "Microphone access was blocked. Allow microphone permissions and retry.",
    ASSET_LOAD_FAILED: "Could not download speech model assets. Check your connection.",
    ENGINE_INIT_FAILED: "Speech engine failed to initialise.",
    TRANSCRIPTION_FAILED: "Transcription failed. Retry recording or upload.",
    INVALID_STATE: "Action is not valid in the current Scribe state.",
  };

  console.error(error.code, messages[error.code], error.cause);
}
```

## `ScribeErrorCode` Reference

| Code | Trigger | Recovery |
| :--- | :--- | :--- |
| `UNSUPPORTED_ENVIRONMENT` | Missing `Worker`, `navigator.mediaDevices.getUserMedia`, or `AudioContext` (e.g. SSR or unsupported browser). | Guard browser-only calls to run on the client (`onMounted`, `useEffect`, or `<ClientOnly>`), and show a fallback UI in unsupported browsers. |
| `PERMISSION_DENIED` | User denied microphone permission or page is not in a secure context (`https://` or `http://localhost`). | Prompt the user to enable microphone access in browser site settings, verify HTTPS, then call `start()` again. Scribe releases any partial audio resources automatically. |
| `ASSET_LOAD_FAILED` | Network error, non-2xx HTTP status, missing CORS headers, or unavailable `fetch` when loading `wasmUrl`, `modelUrl`, or `vadUrl`. | Check asset URLs, HTTP status codes, and `Access-Control-Allow-Origin` headers. Call `load()` again once connectivity is restored. See [TinyASR Assets & Caching](/guide/assets-and-caching). |
| `ENGINE_INIT_FAILED` | The TinyASR runtime or Web Worker failed to initialise (corrupt binary, incompatible WASM/model pair, or worker script load error). | Verify `wasmUrl`, `modelUrl`, and `workerUrl` match your TinyASR build, check browser console for worker/COOP/COEP errors, and re-run `load()`. |
| `TRANSCRIPTION_FAILED` | Audio decoding failed (`Blob` / `ArrayBuffer` invalid or unsupported codec), runtime stream failed mid-session, or worker reported an inference error. | Inspect `error.cause` for the underlying decode or worker error. Call `reset()` to clear the error state and retry with valid audio. |
| `INVALID_STATE` | Illegal lifecycle transition: calling `start()` while `transcribing`, calling `transcribe()` while `listening` or `transcribing`, calling `stop()` before runtime initialisation, or calling methods after `destroy()`. | Check `state.status` before invoking conflicting operations. After `destroy()`, create a new controller with `createScribe()`. |

## Common Troubleshooting Checks

### Microphone works locally but fails in production
Browser `navigator.mediaDevices` is undefined on plain `http://` origins other than `localhost`. Serve production apps over HTTPS.

### `load()` hangs or fails with CORS errors
Open browser DevTools Network tab and inspect the requests for `wasmUrl` and `modelUrl`. Confirm `200 OK`, `Access-Control-Allow-Origin`, and `Content-Type: application/wasm` for `.wasm` files.

### Progress percentage stays indeterminate
`state.progress.ratio` is `null` when the server omits `Content-Length`. Configure your static host or CDN to include `Content-Length` on asset responses.

### Stale model weights after deployment
Browser Cache API serves cached responses by URL under `cacheName` (default `"scribe-tinyasr-v1"`). Either include a content hash or version in your asset URLs (recommended) or bump `cacheName`.
