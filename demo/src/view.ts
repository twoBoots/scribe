import type { ScribeTranscriptEvent, TranscriptSegment } from "../../src/core/index.js";
import type { DemoMode } from "./config.js";
import {
  createEmptyContextForm,
  formatContextSummary,
  normalizeContextForm,
} from "./context-biasing.js";
import type { DemoController, DemoState } from "./controller.js";
import {
  ASSET_STATUS_LABELS,
  CACHE_LABELS,
  STATUS_LABELS,
  formatProgress,
  type CacheIndicator,
} from "./messages.js";
import {
  EVENT_KIND_LABELS,
  deriveCommittedHistory,
  formatRelativeTime,
} from "./transcript-history.js";

export interface ViewElement {
  textContent: string | null;
  hidden: boolean;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface ViewInputElement extends ViewElement {
  value: string;
  checked?: boolean;
  disabled: boolean;
  files?: ArrayLike<Blob & { name?: string }> | null;
}

export interface ViewButtonElement extends ViewElement {
  disabled: boolean;
}

export interface ViewProgressElement extends ViewElement {
  value: number;
  max: number;
}

export interface ViewRoot {
  querySelector(selector: string): unknown;
}

function query<T>(root: ViewRoot, name: string): T | null {
  return (root.querySelector(`[data-scribe="${name}"]`) as T | null) ?? null;
}

function formatCacheBadge(
  indicator: CacheIndicator,
  cacheEnabled: boolean,
  isReady: boolean,
): string {
  if (indicator === "miss") {
    if (!cacheEnabled) {
      return "Network (uncached)";
    }
    return isReady ? CACHE_LABELS.miss : "Network";
  }
  return CACHE_LABELS[indicator];
}

function formatHistory(events: readonly ScribeTranscriptEvent[]): string {
  const history = deriveCommittedHistory(events);
  if (history.length === 0) {
    return "No completed sentences yet.";
  }
  const startMs = events[0]?.timestampMs ?? 0;
  return history
    .map((entry) => {
      const time = formatRelativeTime(entry.timestampMs, startMs);
      const suffix = entry.revised ? " [revised]" : "";
      return `[${time}] ${entry.text}${suffix}`;
    })
    .join("\n");
}

function formatEventLog(events: readonly ScribeTranscriptEvent[]): string {
  if (events.length === 0) {
    return "No model or VAD events yet.";
  }
  const startMs = events[0]?.timestampMs ?? 0;
  return events
    .map((event) => {
      const time = formatRelativeTime(event.timestampMs, startMs);
      const label = EVENT_KIND_LABELS[event.kind];
      return `[${time}] [${label} | ${event.source}] ${event.text}`;
    })
    .join("\n");
}

function renderEventLogElement(
  container: ViewElement,
  events: readonly ScribeTranscriptEvent[],
): void {
  const domContainer = container as unknown as {
    ownerDocument?: Document;
    replaceChildren?: (...nodes: Node[]) => void;
  };
  const doc = domContainer.ownerDocument;
  if (
    doc &&
    typeof doc.createElement === "function" &&
    typeof domContainer.replaceChildren === "function"
  ) {
    if (events.length === 0) {
      domContainer.replaceChildren();
      container.textContent = "No model or VAD events yet.";
      return;
    }
    const startMs = events[0]?.timestampMs ?? 0;
    const rows = events.map((event) => {
      const row = doc.createElement("div");
      row.className = "event-row";
      row.setAttribute("data-event-kind", event.kind);

      const time = doc.createElement("span");
      time.className = "event-time";
      time.textContent = formatRelativeTime(event.timestampMs, startMs);

      const badge = doc.createElement("span");
      badge.className = "event-badge";
      badge.setAttribute("data-event-kind", event.kind);
      badge.textContent = EVENT_KIND_LABELS[event.kind];

      const source = doc.createElement("span");
      source.className = "event-source";
      source.textContent = event.source;

      const text = doc.createElement("span");
      text.className = "event-text";
      text.textContent = event.text;

      row.append(time, badge, source, text);
      return row;
    });
    domContainer.replaceChildren(...rows);
    return;
  }
  container.textContent = formatEventLog(events);
}

function formatSegments(segments: TranscriptSegment[]): string {
  if (segments.length === 0) {
    return "No segments yet.";
  }
  return segments
    .map((segment) => {
      if (segment.startMs !== undefined && segment.endMs !== undefined) {
        const start = (segment.startMs / 1000).toFixed(1);
        const end = (segment.endMs / 1000).toFixed(1);
        return `[${start}s - ${end}s] ${segment.text}`;
      }
      return segment.text;
    })
    .join("\n");
}

export function mountDemoView(root: ViewRoot, controller: DemoController): () => void {
  const modeSelect = query<ViewInputElement>(root, "mode");
  const wasmInput = query<ViewInputElement>(root, "wasm-url");
  const modelInput = query<ViewInputElement>(root, "model-url");
  const vadInput = query<ViewInputElement>(root, "vad-url");
  const workerInput = query<ViewInputElement>(root, "worker-url");
  const languageInput = query<ViewInputElement>(root, "language");
  const cacheCheckbox = query<ViewInputElement>(root, "cache-enabled");
  const applyConfigBtn = query<ViewButtonElement>(root, "apply-config");
  const loadBtn = query<ViewButtonElement>(root, "load-btn");
  const recordBtn = query<ViewButtonElement>(root, "record-btn");
  const fileInput = query<ViewInputElement>(root, "file-input");
  const transcribeBtn = query<ViewButtonElement>(root, "transcribe-btn");
  const resetBtn = query<ViewButtonElement>(root, "reset-btn");
  const fullEventsToggle = query<ViewInputElement>(root, "full-events-toggle");
  const clearCacheBtn = query<ViewButtonElement>(root, "clear-cache-btn");
  const contextTitleInput = query<ViewInputElement>(root, "context-title");
  const contextDescriptionInput = query<ViewInputElement>(root, "context-description");
  const contextCaptionInput = query<ViewInputElement>(root, "context-caption");
  const contextScoreInput = query<ViewInputElement>(root, "context-score");
  const applyContextBtn = query<ViewButtonElement>(root, "apply-context-btn");
  const clearContextBtn = query<ViewButtonElement>(root, "clear-context-btn");
  const contextSummary = query<ViewElement>(root, "context-summary");
  const contextError = query<ViewElement>(root, "context-error");

  const statusBadge = query<ViewElement>(root, "status-badge");
  const progressBar = query<ViewProgressElement>(root, "progress-bar");
  const progressText = query<ViewElement>(root, "progress-text");
  const cacheWasm = query<ViewElement>(root, "cache-wasm");
  const cacheModel = query<ViewElement>(root, "cache-model");
  const assetWasm = query<ViewElement>(root, "asset-wasm");
  const assetModel = query<ViewElement>(root, "asset-model");
  const assetVad = query<ViewElement>(root, "asset-vad");
  const partialOutput = query<ViewElement>(root, "partial-output");
  const finalOutput = query<ViewElement>(root, "final-output");
  const historyOutput = query<ViewElement>(root, "history-output");
  const eventsPanel = query<ViewElement>(root, "events-panel");
  const eventsOutput = query<ViewElement>(root, "events-output");
  const segmentsOutput = query<ViewElement>(root, "segments-output");
  const errorBanner = query<ViewElement>(root, "error-banner");
  const errorTitle = query<ViewElement>(root, "error-title");
  const errorDetail = query<ViewElement>(root, "error-detail");

  const syncConfigInputs = (state: DemoState): void => {
    if (modeSelect) {
      modeSelect.value = state.config.mode;
    }
    if (wasmInput) {
      wasmInput.value = state.config.wasmUrl;
    }
    if (modelInput) {
      modelInput.value = state.config.modelUrl;
    }
    if (vadInput) {
      vadInput.value = state.config.vadUrl;
    }
    if (workerInput) {
      workerInput.value = state.config.workerUrl;
    }
    if (languageInput) {
      languageInput.value = state.config.language;
    }
    if (cacheCheckbox) {
      cacheCheckbox.checked = state.config.cacheEnabled;
    }
  };

  const render = (state: DemoState): void => {
    const { scribe, cache, assets, banner, config } = state;
    const isBusy = scribe.isLoading || scribe.status === "transcribing";

    if (statusBadge) {
      statusBadge.textContent = STATUS_LABELS[scribe.status];
      statusBadge.setAttribute("data-status", scribe.status);
    }

    if (progressBar) {
      progressBar.max = 100;
      if (scribe.isReady) {
        progressBar.value = 100;
      } else if (scribe.progress?.ratio !== null && scribe.progress?.ratio !== undefined) {
        progressBar.value = Math.round(Math.min(1, Math.max(0, scribe.progress.ratio)) * 100);
      } else {
        progressBar.value = 0;
      }
    }

    if (progressText) {
      progressText.textContent =
        scribe.isReady && !scribe.progress ? "Model ready" : formatProgress(scribe.progress);
    }

    if (cacheWasm) {
      cacheWasm.textContent = formatCacheBadge(cache.wasm, config.cacheEnabled, scribe.isReady);
      cacheWasm.setAttribute("data-cache", cache.wasm);
    }

    if (cacheModel) {
      cacheModel.textContent = formatCacheBadge(cache.model, config.cacheEnabled, scribe.isReady);
      cacheModel.setAttribute("data-cache", cache.model);
    }

    if (assetWasm) {
      assetWasm.textContent = `WASM: ${ASSET_STATUS_LABELS[assets.wasm]}`;
      assetWasm.setAttribute("data-asset-status", assets.wasm);
    }

    if (assetModel) {
      assetModel.textContent = `Model: ${ASSET_STATUS_LABELS[assets.model]}`;
      assetModel.setAttribute("data-asset-status", assets.model);
    }

    if (assetVad) {
      assetVad.textContent = `VAD: ${ASSET_STATUS_LABELS[assets.vad]}`;
      assetVad.setAttribute("data-asset-status", assets.vad);
    }

    if (loadBtn) {
      loadBtn.hidden = scribe.isReady;
      loadBtn.disabled = isBusy || scribe.isListening;
    }

    if (recordBtn) {
      recordBtn.disabled = isBusy;
      recordBtn.textContent = scribe.isListening ? "Stop recording" : "Start recording";
      recordBtn.setAttribute("aria-pressed", scribe.isListening ? "true" : "false");
    }

    if (transcribeBtn) {
      transcribeBtn.disabled = isBusy || scribe.isListening;
    }

    if (partialOutput) {
      partialOutput.textContent =
        scribe.partialTranscript.length > 0
          ? scribe.partialTranscript
          : "No live partial transcript yet.";
    }

    if (finalOutput) {
      finalOutput.textContent =
        scribe.transcript.length > 0 ? scribe.transcript : "No transcript yet.";
    }

    if (historyOutput) {
      historyOutput.textContent = formatHistory(scribe.events);
    }

    const showFullEvents = Boolean(fullEventsToggle?.checked);
    if (eventsPanel) {
      eventsPanel.hidden = !showFullEvents;
    }
    if (eventsOutput) {
      renderEventLogElement(eventsOutput, scribe.events);
    }

    if (segmentsOutput) {
      segmentsOutput.textContent = formatSegments(scribe.segments);
    }

    if (errorBanner) {
      errorBanner.hidden = banner === null;
      errorBanner.setAttribute("data-error-code", banner ? banner.code : "");
    }
    if (errorTitle) {
      errorTitle.textContent = banner ? banner.title : "";
    }
    if (errorDetail) {
      errorDetail.textContent = banner ? banner.detail : "";
    }

    if (contextSummary) {
      contextSummary.textContent = formatContextSummary(state.context);
    }
  };

  const onApplyConfig = (): void => {
    const mode: DemoMode = modeSelect?.value === "mock" ? "mock" : "live";
    void controller.updateConfig({
      mode,
      wasmUrl: wasmInput?.value ?? controller.getState().config.wasmUrl,
      modelUrl: modelInput?.value ?? controller.getState().config.modelUrl,
      vadUrl: vadInput?.value ?? controller.getState().config.vadUrl,
      workerUrl: workerInput?.value ?? controller.getState().config.workerUrl,
      language: languageInput?.value ?? controller.getState().config.language,
      cacheEnabled: cacheCheckbox?.checked ?? controller.getState().config.cacheEnabled,
    });
  };

  const onLoad = (): void => {
    void controller.load();
  };

  const onRecord = (): void => {
    void controller.toggleRecording();
  };

  const onTranscribe = (): void => {
    const file = fileInput?.files?.[0];
    if (!file) {
      return;
    }
    void controller.transcribeFile(file, file.name);
  };

  const onReset = (): void => {
    controller.reset();
  };

  const onToggleFullEvents = (): void => {
    render(controller.getState());
  };

  const onClearCache = (): void => {
    void controller.clearCache();
  };

  const onApplyContext = (): void => {
    const parsed = normalizeContextForm({
      title: contextTitleInput?.value ?? "",
      description: contextDescriptionInput?.value ?? "",
      caption: contextCaptionInput?.value ?? "",
      score: contextScoreInput?.value ?? "",
    });
    if (parsed.error) {
      if (contextError) {
        contextError.textContent = parsed.error;
        contextError.hidden = false;
      }
      return;
    }
    if (contextError) {
      contextError.textContent = "";
      contextError.hidden = true;
    }
    void controller.setContext(parsed.context);
  };

  const onClearContext = (): void => {
    const empty = createEmptyContextForm();
    if (contextTitleInput) {
      contextTitleInput.value = empty.title;
    }
    if (contextDescriptionInput) {
      contextDescriptionInput.value = empty.description;
    }
    if (contextCaptionInput) {
      contextCaptionInput.value = empty.caption;
    }
    if (contextScoreInput) {
      contextScoreInput.value = String(empty.score);
    }
    if (contextError) {
      contextError.textContent = "";
      contextError.hidden = true;
    }
    void controller.setContext(null);
  };

  applyConfigBtn?.addEventListener("click", onApplyConfig);
  loadBtn?.addEventListener("click", onLoad);
  recordBtn?.addEventListener("click", onRecord);
  transcribeBtn?.addEventListener("click", onTranscribe);
  resetBtn?.addEventListener("click", onReset);
  fullEventsToggle?.addEventListener("change", onToggleFullEvents);
  clearCacheBtn?.addEventListener("click", onClearCache);
  applyContextBtn?.addEventListener("click", onApplyContext);
  clearContextBtn?.addEventListener("click", onClearContext);

  const initialState = controller.getState();
  syncConfigInputs(initialState);
  render(initialState);

  const unsubscribe = controller.subscribe(render);

  return () => {
    unsubscribe();
    applyConfigBtn?.removeEventListener("click", onApplyConfig);
    loadBtn?.removeEventListener("click", onLoad);
    recordBtn?.removeEventListener("click", onRecord);
    transcribeBtn?.removeEventListener("click", onTranscribe);
    resetBtn?.removeEventListener("click", onReset);
    fullEventsToggle?.removeEventListener("change", onToggleFullEvents);
    clearCacheBtn?.removeEventListener("click", onClearCache);
    applyContextBtn?.removeEventListener("click", onApplyContext);
    clearContextBtn?.removeEventListener("click", onClearContext);
  };
}
