# TinyASR Assets & Caching

`@twoBoots/scribe` does not bundle TinyASR binary weights inside the npm package. Host the WebAssembly module and model weights on your own static origin or CDN and pass their URLs to `createScribe`.

## Asset Configuration

```ts
import { createScribe } from "@twoBoots/scribe";

const scribe = createScribe({
  wasmUrl: "https://cdn.example.com/tinyasr/tinyasr.wasm",
  modelUrl: "https://cdn.example.com/tinyasr/tinyasr-en.bin",
  vadUrl: "https://cdn.example.com/tinyasr/vad.bin",
  workerUrl: new URL("./tinyasr-worker.js", import.meta.url),
  cache: true,
  cacheName: "scribe-tinyasr-v1",
});
```

| Option | Required | Description |
| :--- | :--- | :--- |
| `wasmUrl` | Yes | TinyASR WebAssembly binary (`.wasm`). |
| `modelUrl` | Yes | TinyASR acoustic/language model binary. |
| `vadUrl` | No | Optional Voice Activity Detection (VAD) model binary. |
| `workerUrl` | No | Custom Web Worker entry URL if you override the default worker runtime. |

Assets load sequentially in the order `wasm` -> `model` -> `vad` (when `vadUrl` is set).

## Hosting Headers: CORS, MIME Types, and Cross-Origin Isolation

### MIME Types
Serve `.wasm` files with `Content-Type: application/wasm` so browsers can compile modules efficiently. Serve model weights as `application/octet-stream`.

### CORS
When hosting assets on a separate CDN domain, return CORS headers on every asset response:

```http
Access-Control-Allow-Origin: https://app.example.com
```

Without valid CORS headers, browser `fetch` rejects and `load()` surfaces `ASSET_LOAD_FAILED`.

### Cross-Origin Isolation (COOP / COEP)
If your TinyASR WASM build uses `SharedArrayBuffer` / WebAssembly threads, serve your HTML document with cross-origin isolation headers:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Cross-origin CDN assets must then include:

```http
Cross-Origin-Resource-Policy: cross-origin
```

Single-threaded WASM builds do not require COOP/COEP headers.

## Browser Cache API Behaviour

Scribe caches downloaded binaries in the browser Cache API by default:

- `cache`: defaults to `true`. Set `cache: false` to bypass Cache API reads and writes.
- `cacheName`: defaults to `"scribe-tinyasr-v1"` (`DEFAULT_CACHE_NAME`). Bump `cacheName` or version asset filenames (e.g. `tinyasr-v2.bin`) when deploying new weights.

### Cache Hit & Fallback Rules
1. On `load()`, Scribe checks `caches.open(cacheName)` and `cache.match(url)` before issuing a network request.
2. On a cache hit, the binary is returned from local storage with zero network traffic and a single `DownloadProgress` event (`ratio: 1`).
3. If the Cache API is unavailable (insecure HTTP context, restricted iframe, or SSR) or throws an error (such as storage quota exceeded), Scribe falls back to an uncached `fetch` without failing the load.

## Streaming Download Progress

During network fetches, Scribe streams response chunks via `ReadableStream` and updates `state.progress` (`DownloadProgress`):

```ts
scribe.subscribe((state) => {
  if (!state.isLoading || !state.progress) {
    return;
  }

  const { asset, loaded, total, ratio } = state.progress;
  const pct = ratio !== null ? `${Math.round(ratio * 100)}%` : `${loaded} bytes`;
  console.log(`Downloading ${asset}: ${pct}`);
});
```

- Send an accurate `Content-Length` header on your static server or CDN so `total` and `ratio` (`0` to `1`) are populated.
- If `Content-Length` is omitted (or stripped by on-the-fly compression), `total` and `ratio` are `null`, while `loaded` still reports received bytes.
- For pre-compressed binaries, disable gzip/brotli re-compression on `.bin` and `.wasm` routes where needed so `Content-Length` reflects actual transferred bytes.

## Related

- [Core API (`createScribe`)](/api/core)
- [Error Codes & Troubleshooting](/reference/errors)
