# Scribe Browser Playground

Static browser harness for `@twoBoots/scribe` (`createScribe`). Use it to verify TinyASR asset loading, browser Cache API hits and misses, live microphone streaming, audio file transcription, and error banners without wiring a framework app.

## Local Preview

Build the static bundle from the repository root:

```bash
npm install
npm run build:demo
```

Serve `demo/dist/` over HTTP (required for ES modules, Web Workers, and the Cache API):

```bash
python3 -m http.server --directory demo/dist 4173
```

Open `http://localhost:4173` in a modern browser.

## Runtime Modes

### Live Mode (Default)
- Pre-populates the TinyASR WASM URL and `.tzf.gz` model pack URL with official Telegram TinyASR defaults.
- Override the WASM, model, or optional worker URL at any time and click **Apply configuration**. Applying changes destroys the active Scribe instance before initialising a new one.
- Remote asset hosts must serve valid CORS headers (`Access-Control-Allow-Origin`) and respond with `Content-Length` for percentage progress bars.

### Offline Mock Mode
- Select **Offline mock** in the runtime mode dropdown and click **Apply configuration**.
- Runs the real `createScribe` controller with a deterministic local runtime, simulated chunked downloads, synthetic microphone capture, and an offline audio decoder.
- Works with zero network access and no microphone hardware.

## Cache API Verification

- **Cache miss**: First load fetches assets and stores them in the `scribe-tinyasr-v1` Cache Storage bucket. Badges report `Network (cached)` (or `Network (uncached)` when caching is disabled).
- **Cache hit**: Re-applying configuration or reloading with the same URLs reads directly from Cache Storage and reports `Cache hit`.
- **Clear cache**: Click **Clear cache** to delete the `scribe-tinyasr-v1` bucket and force fresh downloads on the next load.

## Hosting & GitHub Pages (VitePress)

`demo/dist/` is a self-contained static bundle (`index.html`, `styles.css`, `main.js`) using relative asset paths (`./styles.css`, `./main.js`).

- **Standalone static host**: Deploy the contents of `demo/dist/` to any static file host.
- **GitHub Pages VitePress docs site**: Copy `demo/dist/` into your VitePress static public directory (for example `docs/public/demo/`). Relative paths ensure the playground resolves cleanly at `/<repo>/demo/` without custom base-path rewrites.
