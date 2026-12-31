<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { ScribeContext, ScribeController, ScribeState } from "../../src/index.js";
import {
  DEFAULT_LIVE_MODEL_URL,
  DEFAULT_LIVE_VAD_URL,
  DEFAULT_LIVE_WASM_URL,
  EVENT_KIND_LABELS,
  createEmptyContextForm,
  createInitialAssetIndicators,
  createLiveDemoScribe,
  createSimulatedDemoScribe,
  deriveCommittedHistory,
  formatContextSummary,
  formatRelativeTime,
  normalizeContextForm,
  reduceAssetIndicators,
  type AssetIndicatorUrls,
  type AssetIndicators,
  type AssetLoadStatus,
} from "./demo-controller.js";

type DemoMode = "simulated" | "live";

const ASSET_STATUS_LABELS: Record<AssetLoadStatus, string> = {
  idle: "Idle",
  loading: "Loading",
  loaded: "Loaded",
  error: "Error",
  skipped: "Skipped",
};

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
  events: [],
  error: null,
});
const assetIndicators = ref<AssetIndicators>(createInitialAssetIndicators(false));
const showFullEvents = ref(false);
const contextForm = ref(createEmptyContextForm());
const activeContext = ref<ScribeContext | null>(null);
const contextError = ref<string | null>(null);
const contextSummary = computed(() => formatContextSummary(activeContext.value));
const committedHistory = computed(() => deriveCommittedHistory(state.value.events));
const sessionStartMs = computed(() => state.value.events[0]?.timestampMs ?? 0);

function getActiveAssetUrls(): AssetIndicatorUrls {
  if (mode.value === "simulated") {
    return {
      wasmUrl: "https://demo.local/tinyasr.wasm",
      modelUrl: "https://demo.local/tinyasr-model.bin",
    };
  }
  return {
    wasmUrl: wasmUrl.value.trim(),
    modelUrl: modelUrl.value.trim(),
    vadUrl: vadUrl.value.trim() || undefined,
  };
}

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
  const urls = getActiveAssetUrls();
  const hasVad = Boolean(urls.vadUrl);
  controller = next;
  state.value = next.getState();
  assetIndicators.value = reduceAssetIndicators(
    createInitialAssetIndicators(hasVad),
    state.value,
    urls,
  );
  unsubscribe = next.subscribe((snapshot) => {
    state.value = snapshot;
    assetIndicators.value = reduceAssetIndicators(assetIndicators.value, snapshot, urls);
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
      attachController(createSimulatedDemoScribe({ context: activeContext.value ?? undefined }));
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
          context: activeContext.value ?? undefined,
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

async function handleApplyContext(): Promise<void> {
  const parsed = normalizeContextForm(contextForm.value);
  if (parsed.error) {
    contextError.value = parsed.error;
    return;
  }
  contextError.value = null;
  activeContext.value = parsed.context;
  const active = await ensureController();
  try {
    await active?.setContext(parsed.context);
  } catch {
    // Error is already captured in state.error by createScribe.
  }
}

async function handleClearContext(): Promise<void> {
  contextForm.value = createEmptyContextForm();
  contextError.value = null;
  activeContext.value = null;
  const active = await ensureController();
  try {
    await active?.setContext(null);
  } catch {
    // Error is already captured in state.error by createScribe.
  }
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
      <div class="scribe-asset-indicators" role="status" aria-live="polite" aria-label="Asset load status">
        <span
          class="scribe-asset-pill"
          data-asset="wasm"
          :data-asset-status="assetIndicators.wasm"
          :aria-label="`WASM: ${ASSET_STATUS_LABELS[assetIndicators.wasm]}`"
        >
          <span class="scribe-asset-dot" aria-hidden="true"></span>
          WASM: {{ ASSET_STATUS_LABELS[assetIndicators.wasm] }}
        </span>
        <span
          class="scribe-asset-pill"
          data-asset="model"
          :data-asset-status="assetIndicators.model"
          :aria-label="`Model: ${ASSET_STATUS_LABELS[assetIndicators.model]}`"
        >
          <span class="scribe-asset-dot" aria-hidden="true"></span>
          Model: {{ ASSET_STATUS_LABELS[assetIndicators.model] }}
        </span>
        <span
          class="scribe-asset-pill"
          data-asset="vad"
          :data-asset-status="assetIndicators.vad"
          :aria-label="`VAD: ${ASSET_STATUS_LABELS[assetIndicators.vad]}`"
        >
          <span class="scribe-asset-dot" aria-hidden="true"></span>
          VAD: {{ ASSET_STATUS_LABELS[assetIndicators.vad] }}
        </span>
      </div>
    </div>

    <div class="scribe-demo-actions">
      <button
        v-if="!state.isReady"
        type="button"
        :disabled="state.isLoading || state.isListening"
        @click="handleLoad"
      >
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
      <label class="scribe-toggle">
        <input v-model="showFullEvents" type="checkbox" data-scribe="full-events-toggle" />
        <span>Show full model &amp; VAD events</span>
      </label>
    </div>

    <details class="scribe-context-panel" data-scribe="context-panel">
      <summary>
        <span>Context Biasing</span>
        <span class="scribe-context-summary">{{ contextSummary }}</span>
      </summary>
      <div class="scribe-context-body">
        <div class="scribe-demo-inputs">
          <label>
            <span>Title / brands</span>
            <input
              v-model="contextForm.title"
              type="text"
              placeholder="twoBoots Scribe, TinyASR"
            />
          </label>
          <label>
            <span>Score (default 1.5)</span>
            <input
              v-model="contextForm.score"
              type="number"
              step="0.1"
              min="0"
              placeholder="1.5"
            />
          </label>
          <label class="scribe-context-wide">
            <span>Description / glossary</span>
            <textarea
              v-model="contextForm.description"
              rows="2"
              placeholder="Domain terms, acronyms, product notes"
            ></textarea>
          </label>
          <label class="scribe-context-wide">
            <span>Caption</span>
            <input
              v-model="contextForm.caption"
              type="text"
              placeholder="Optional prompt or screen context"
            />
          </label>
        </div>
        <p v-if="contextError" class="scribe-context-error" role="alert">{{ contextError }}</p>
        <div class="scribe-demo-actions">
          <button type="button" @click="handleApplyContext">Apply Context</button>
          <button type="button" @click="handleClearContext">Clear Context</button>
        </div>
      </div>
    </details>

    <div v-if="!showFullEvents" class="scribe-demo-output" data-view="clean">
      <ol v-if="committedHistory.length > 0" class="scribe-history-list" aria-live="polite">
        <li v-for="entry in committedHistory" :key="entry.id" class="scribe-history-item">
          <span class="scribe-event-time">{{ formatRelativeTime(entry.timestampMs, sessionStartMs) }}</span>
          <span class="scribe-history-text">{{ entry.text }}</span>
          <span v-if="entry.revised" class="scribe-event-badge" data-event-kind="replace">Revised</span>
        </li>
      </ol>
      <p v-if="state.partialTranscript" class="scribe-partial" aria-live="polite">
        <strong>Listening:</strong> {{ state.partialTranscript }}
      </p>
      <p
        v-if="committedHistory.length === 0 && !state.partialTranscript && state.transcript"
        class="scribe-final"
      >
        <strong>Transcript:</strong> {{ state.transcript }}
      </p>
      <p
        v-if="committedHistory.length === 0 && !state.partialTranscript && !state.transcript"
        class="scribe-empty"
      >
        {{
          state.isReady
            ? "Model loaded. Trigger Start Listening or transcribe audio above."
            : "No transcript yet. Trigger Load Model or Start Listening above."
        }}
      </p>
    </div>

    <div v-else class="scribe-demo-output" data-view="full">
      <ol v-if="state.events.length > 0" class="scribe-event-log" aria-live="polite">
        <li
          v-for="event in state.events"
          :key="event.id"
          class="scribe-event-row"
          :data-event-kind="event.kind"
        >
          <span class="scribe-event-time">{{ formatRelativeTime(event.timestampMs, sessionStartMs) }}</span>
          <span class="scribe-event-badge" :data-event-kind="event.kind">
            {{ EVENT_KIND_LABELS[event.kind] }}
          </span>
          <span class="scribe-event-source">{{ event.source }}</span>
          <span class="scribe-event-text">{{ event.text }}</span>
        </li>
      </ol>
      <p v-else class="scribe-empty">
        No model or VAD events recorded yet. Trigger Start Listening or transcribe audio above.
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

.scribe-demo-inputs input,
.scribe-demo-inputs textarea {
  padding: 6px 8px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
}

.scribe-context-panel {
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  padding: 8px 12px;
  margin-bottom: 12px;
  background: var(--vp-c-bg);
}

.scribe-context-panel summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  font-weight: 600;
  font-size: 0.88rem;
}

.scribe-context-summary {
  font-weight: 500;
  font-size: 0.8rem;
  color: var(--vp-c-text-2);
}

.scribe-context-body {
  margin-top: 10px;
}

.scribe-context-wide {
  grid-column: 1 / -1;
}

.scribe-context-error {
  margin: 0 0 8px;
  font-size: 0.84rem;
  color: var(--vp-c-danger-1);
}

.scribe-demo-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.scribe-asset-indicators {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.scribe-asset-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 500;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
}

.scribe-asset-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}

.scribe-asset-pill[data-asset-status="idle"] {
  border-color: var(--vp-c-divider);
  color: var(--vp-c-text-2);
}

.scribe-asset-pill[data-asset-status="idle"] .scribe-asset-dot {
  background: #9ca3af;
}

.scribe-asset-pill[data-asset-status="loading"] {
  border-color: #d97706;
  background: rgba(245, 158, 11, 0.12);
  color: #b45309;
}

.scribe-asset-pill[data-asset-status="loading"] .scribe-asset-dot {
  background: #f59e0b;
}

.scribe-asset-pill[data-asset-status="loaded"] {
  border-color: #16a34a;
  background: rgba(34, 197, 94, 0.12);
  color: #15803d;
}

.scribe-asset-pill[data-asset-status="loaded"] .scribe-asset-dot {
  background: #22c55e;
}

.scribe-asset-pill[data-asset-status="error"] {
  border-color: #dc2626;
  background: rgba(239, 68, 68, 0.12);
  color: #b91c1c;
}

.scribe-asset-pill[data-asset-status="error"] .scribe-asset-dot {
  background: #ef4444;
}

:global(.dark) .scribe-asset-pill[data-asset-status="loading"] {
  border-color: #f59e0b;
  color: #fde68a;
}

:global(.dark) .scribe-asset-pill[data-asset-status="loaded"] {
  border-color: #22c55e;
  color: #6ee7b7;
}

:global(.dark) .scribe-asset-pill[data-asset-status="error"] {
  border-color: #f87171;
  color: #fecaca;
}

.scribe-asset-pill[data-asset-status="skipped"] {
  border-style: dashed;
  border-color: var(--vp-c-divider);
  color: var(--vp-c-text-3);
  opacity: 0.85;
}

.scribe-asset-pill[data-asset-status="skipped"] .scribe-asset-dot {
  background: #9ca3af;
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

.scribe-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.85rem;
  color: var(--vp-c-text-2);
  cursor: pointer;
  margin-left: auto;
}

.scribe-history-list,
.scribe-event-log {
  list-style: none;
  margin: 0 0 8px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.scribe-history-item,
.scribe-event-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  font-size: 0.9rem;
}

.scribe-event-row[data-event-kind="partial"] .scribe-event-text {
  color: var(--vp-c-text-2);
  font-style: italic;
}

.scribe-event-time {
  font-family: var(--vp-font-family-mono);
  font-size: 0.78rem;
  color: var(--vp-c-text-3);
}

.scribe-event-source {
  font-family: var(--vp-font-family-mono);
  font-size: 0.74rem;
  text-transform: uppercase;
  color: var(--vp-c-text-3);
}

.scribe-event-badge {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 0.74rem;
  font-weight: 600;
  border: 1px solid var(--vp-c-divider);
}

.scribe-event-badge[data-event-kind="partial"] {
  border-color: #d97706;
  background: rgba(245, 158, 11, 0.12);
  color: #b45309;
}

.scribe-event-badge[data-event-kind="commit"] {
  border-color: #16a34a;
  background: rgba(34, 197, 94, 0.12);
  color: #15803d;
}

.scribe-event-badge[data-event-kind="replace"] {
  border-color: #2563eb;
  background: rgba(59, 130, 246, 0.12);
  color: #1d4ed8;
}

.scribe-event-badge[data-event-kind="final"] {
  border-color: #7c3aed;
  background: rgba(139, 92, 246, 0.12);
  color: #6d28d9;
}

:global(.dark) .scribe-event-badge[data-event-kind="partial"] {
  border-color: #f59e0b;
  color: #fde68a;
}

:global(.dark) .scribe-event-badge[data-event-kind="commit"] {
  border-color: #22c55e;
  color: #6ee7b7;
}

:global(.dark) .scribe-event-badge[data-event-kind="replace"] {
  border-color: #60a5fa;
  color: #bfdbfe;
}

:global(.dark) .scribe-event-badge[data-event-kind="final"] {
  border-color: #a78bfa;
  color: #ddd6fe;
}
</style>
