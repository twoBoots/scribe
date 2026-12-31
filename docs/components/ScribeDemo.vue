<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { ScribeController, ScribeState } from "../../src/index.js";
import {
  DEFAULT_LIVE_MODEL_URL,
  DEFAULT_LIVE_VAD_URL,
  DEFAULT_LIVE_WASM_URL,
  createLiveDemoScribe,
  createSimulatedDemoScribe,
} from "./demo-controller.js";

type DemoMode = "simulated" | "live";

const mode = ref<DemoMode>("simulated");
const wasmUrl = ref(DEFAULT_LIVE_WASM_URL);
const modelUrl = ref(DEFAULT_LIVE_MODEL_URL);
const vadUrl = ref(DEFAULT_LIVE_VAD_URL);
const workerUrl = ref("");
const language = ref("en");

const state = ref<ScribeState>({
  status: "idle",
  isReady: false,
  isListening: false,
  isLoading: false,
  progress: null,
  partialTranscript: "",
  transcript: "",
  segments: [],
  error: null,
});

let controller: ScribeController | null = null;
let unsubscribe: (() => void) | null = null;
let rebuildPromise: Promise<void> | null = null;

async function teardownController(): Promise<void> {
  unsubscribe?.();
  unsubscribe = null;
  if (controller) {
    const active = controller;
    controller = null;
    await active.destroy();
  }
}

function attachController(next: ScribeController): void {
  controller = next;
  state.value = next.getState();
  unsubscribe = next.subscribe((snapshot) => {
    state.value = snapshot;
  });
}

function rebuildController(): Promise<void> {
  const previous = rebuildPromise;
  const run = async (): Promise<void> => {
    if (previous) {
      await previous;
    }
    await teardownController();
    if (mode.value === "simulated") {
      attachController(createSimulatedDemoScribe());
    } else {
      attachController(
        createLiveDemoScribe({
          wasmUrl: wasmUrl.value.trim(),
          modelUrl: modelUrl.value.trim(),
          vadUrl: vadUrl.value.trim() || undefined,
          workerUrl: workerUrl.value.trim() || undefined,
          workerFactory: () =>
            new Worker(new URL("../../src/worker/index.ts", import.meta.url), {
              type: "module",
            }),
          language: language.value.trim() || undefined,
        }),
      );
    }
  };

  const current = run().finally(() => {
    if (rebuildPromise === current) {
      rebuildPromise = null;
    }
  });
  rebuildPromise = current;
  return current;
}

async function ensureController(): Promise<ScribeController | null> {
  if (rebuildPromise) {
    await rebuildPromise;
  }
  if (!controller) {
    await rebuildController();
  }
  return controller;
}

async function selectMode(nextMode: DemoMode): Promise<void> {
  if (mode.value === nextMode) {
    return;
  }
  mode.value = nextMode;
  await rebuildController();
}

async function handleLoad(): Promise<void> {
  const active = await ensureController();
  try {
    await active?.load();
  } catch {
    // Error is already captured in state.error by createScribe.
  }
}

async function handleToggleRecording(): Promise<void> {
  const active = await ensureController();
  try {
    if (state.value.isListening) {
      await active?.stop();
    } else {
      await active?.start();
    }
  } catch {
    // Error is already captured in state.error by createScribe.
  }
}

async function handleSampleTranscribe(): Promise<void> {
  const active = await ensureController();
  try {
    await active?.transcribe(new Float32Array(16000));
  } catch {
    // Error is already captured in state.error by createScribe.
  }
}

async function handleFileUpload(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) {
    return;
  }
  const active = await ensureController();
  try {
    await active?.transcribe(file);
  } catch {
    // Error is already captured in state.error by createScribe.
  } finally {
    input.value = "";
  }
}

function handleReset(): void {
  controller?.reset();
}

const progressLabel = computed(() => {
  const progress = state.value.progress;
  if (!progress) {
    return "";
  }
  const pct =
    progress.ratio !== null ? `${Math.round(progress.ratio * 100)}%` : `${progress.loaded} B`;
  return `${progress.asset}: ${pct}`;
});

onMounted(() => {
  void rebuildController();
});

onBeforeUnmount(() => {
  void teardownController();
});
</script>

<template>
  <div class="scribe-demo">
    <div class="scribe-demo-tabs" role="tablist" aria-label="Demo mode">
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'simulated'"
        :class="['scribe-tab', { active: mode === 'simulated' }]"
        @click="selectMode('simulated')"
      >
        Simulated Mode
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'live'"
        :class="['scribe-tab', { active: mode === 'live' }]"
        @click="selectMode('live')"
      >
        Live URL Mode
      </button>
    </div>

    <div v-if="mode === 'live'" class="scribe-demo-inputs">
      <label>
        <span>wasmUrl</span>
        <input v-model="wasmUrl" type="url" :placeholder="DEFAULT_LIVE_WASM_URL" @change="rebuildController" />
      </label>
      <label>
        <span>modelUrl</span>
        <input v-model="modelUrl" type="url" :placeholder="DEFAULT_LIVE_MODEL_URL" @change="rebuildController" />
      </label>
      <label>
        <span>vadUrl (Silero VAD)</span>
        <input v-model="vadUrl" type="url" :placeholder="DEFAULT_LIVE_VAD_URL" @change="rebuildController" />
      </label>
      <label>
        <span>workerUrl (optional override)</span>
        <input v-model="workerUrl" type="url" placeholder="Built-in TinyASR worker" @change="rebuildController" />
      </label>
      <label>
        <span>language</span>
        <input v-model="language" type="text" placeholder="en" @change="rebuildController" />
      </label>
    </div>

    <div class="scribe-demo-status">
      <span class="scribe-badge" :data-status="state.status">{{ state.status }}</span>
      <span v-if="progressLabel" class="scribe-progress">{{ progressLabel }}</span>
    </div>

    <div class="scribe-demo-actions">
      <button type="button" :disabled="state.isLoading || state.isListening" @click="handleLoad">
        Load Model
      </button>
      <button type="button" :disabled="state.isLoading" @click="handleToggleRecording">
        {{ state.isListening ? "Stop Listening" : "Start Listening" }}
      </button>
      <button
        v-if="mode === 'simulated'"
        type="button"
        :disabled="state.isLoading || state.isListening"
        @click="handleSampleTranscribe"
      >
        Transcribe Sample
      </button>
      <label v-else class="scribe-file-btn">
        <span>Transcribe Audio File</span>
        <input type="file" accept="audio/*" :disabled="state.isLoading || state.isListening" @change="handleFileUpload" />
      </label>
      <button type="button" @click="handleReset">Reset</button>
    </div>

    <div class="scribe-demo-output">
      <p v-if="state.partialTranscript" class="scribe-partial">
        <strong>Partial:</strong> {{ state.partialTranscript }}
      </p>
      <p v-if="state.transcript" class="scribe-final">
        <strong>Transcript:</strong> {{ state.transcript }}
      </p>
      <p v-if="!state.partialTranscript && !state.transcript" class="scribe-empty">
        No transcript yet. Trigger Load Model or Start Listening above.
      </p>
    </div>

    <div v-if="state.error" class="scribe-demo-error" role="alert">
      <strong>{{ state.error.code }}</strong>: {{ state.error.message }}
    </div>
  </div>
</template>

<style scoped>
.scribe-demo {
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  padding: 16px;
  margin: 16px 0;
  background: var(--vp-c-bg-soft);
}

.scribe-demo-tabs {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.scribe-tab {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  cursor: pointer;
  font-size: 0.9rem;
}

.scribe-tab.active {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
  font-weight: 600;
}

.scribe-demo-inputs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}

.scribe-demo-inputs label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.85rem;
}

.scribe-demo-inputs input {
  padding: 6px 8px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
}

.scribe-demo-status {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.scribe-badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
  background: var(--vp-c-default-soft);
  text-transform: uppercase;
}

.scribe-progress {
  font-size: 0.85rem;
  color: var(--vp-c-text-2);
}

.scribe-demo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.scribe-demo-actions button,
.scribe-file-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--vp-c-brand-1);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  cursor: pointer;
  font-size: 0.88rem;
}

.scribe-demo-actions button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.scribe-file-btn input {
  display: none;
}

.scribe-demo-output {
  padding: 12px;
  border-radius: 6px;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  min-height: 56px;
}

.scribe-partial {
  color: var(--vp-c-text-2);
  margin: 0 0 6px;
}

.scribe-final {
  margin: 0;
}

.scribe-empty {
  margin: 0;
  color: var(--vp-c-text-3);
}

.scribe-demo-error {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--vp-c-danger-1);
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
  font-size: 0.9rem;
}
</style>
