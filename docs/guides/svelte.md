# Svelte (`useScribe`)

The Svelte adapter wraps `createScribe` in a Svelte-compatible reactive primitive (store / runes state) with deterministic cleanup via `destroy()`.

## Import

```ts
import { useScribe } from "@twoBoots/scribe/svelte";
```

## Basic Usage

```svelte
<script lang="ts">
  import { onDestroy } from "svelte";
  import { useScribe } from "@twoBoots/scribe/svelte";

  const scribe = useScribe({
    wasmUrl: "/assets/tinyasr.wasm",
    modelUrl: "/assets/tinyasr-model.bin",
    language: "en",
  });

  onDestroy(() => {
    void scribe.destroy();
  });

  async function toggleRecording(): Promise<void> {
    if ($scribe.isListening) {
      await scribe.stop();
    } else {
      await scribe.start();
    }
  }

  async function handleFileChange(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      await scribe.transcribe(file);
    }
  }
</script>

<section>
  <p>Status: {$scribe.status}</p>

  {#if $scribe.isLoading && $scribe.progress}
    <p>
      Loading {$scribe.progress.asset}:
      {$scribe.progress.ratio !== null
        ? `${Math.round($scribe.progress.ratio * 100)}%`
        : `${$scribe.progress.loaded} B`}
    </p>
  {/if}

  <div>
    <button type="button" disabled={$scribe.isLoading} on:click={() => void scribe.load()}>
      Preload Model
    </button>
    <button type="button" disabled={$scribe.isLoading} on:click={toggleRecording}>
      {$scribe.isListening ? "Stop" : $scribe.isReady ? "Record" : "Load & Record"}
    </button>
    <button type="button" on:click={() => scribe.reset()}>Reset</button>
  </div>

  <input type="file" accept="audio/*" on:change={handleFileChange} />

  {#if $scribe.partialTranscript}
    <p>{$scribe.partialTranscript}</p>
  {/if}

  {#if $scribe.transcript}
    <p>{$scribe.transcript}</p>
  {/if}

  {#if $scribe.error}
    <p role="alert">{$scribe.error.code}: {$scribe.error.message}</p>
  {/if}
</section>
```

## Lifecycle & Cleanup

- Call `scribe.destroy()` in `onDestroy` (or allow the adapter's component lifecycle hook to run when created inside component initialisation) so microphone tracks and Web Workers are released cleanly on unmount.
- In SvelteKit SSR, module import and initial state creation are safe on the server. Trigger `load()`, `start()`, and `transcribe()` only in browser event handlers or `onMount`.

## Error Handling

Read `$scribe.error` for reactive UI feedback, or catch rejected calls with `isScribeError`. See [Error Codes & Troubleshooting](/reference/errors) for all error codes and recovery steps.
