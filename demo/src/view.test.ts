import { describe, expect, it, vi } from "vitest";
import { createDemoController } from "./controller.js";
import { mountDemoView, type ViewRoot } from "./view.js";

class FakeElement {
  textContent = "";
  value: string | number = "";
  checked = false;
  disabled = false;
  hidden = false;
  max = 100;
  files: ArrayLike<Blob & { name?: string }> | null = null;
  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Set<() => void>>();

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  addEventListener(type: string, listener: () => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }
}

function createFakeDom(): { root: ViewRoot; elements: Record<string, FakeElement> } {
  const keys = [
    "mode",
    "wasm-url",
    "model-url",
    "vad-url",
    "worker-url",
    "language",
    "cache-enabled",
    "apply-config",
    "load-btn",
    "record-btn",
    "file-input",
    "transcribe-btn",
    "reset-btn",
    "full-events-toggle",
    "clear-cache-btn",
    "context-title",
    "context-description",
    "context-caption",
    "context-score",
    "apply-context-btn",
    "clear-context-btn",
    "context-summary",
    "context-error",
    "status-badge",
    "progress-bar",
    "progress-text",
    "cache-wasm",
    "cache-model",
    "asset-wasm",
    "asset-model",
    "asset-vad",
    "partial-output",
    "final-output",
    "history-output",
    "events-panel",
    "events-output",
    "segments-output",
    "error-banner",
    "error-title",
    "error-detail",
  ] as const;

  const elements: Record<string, FakeElement> = {};
  for (const key of keys) {
    elements[key] = new FakeElement();
  }

  const root: ViewRoot = {
    querySelector(selector: string) {
      const match = /^\[data-scribe="(.+)"\]$/.exec(selector);
      const key = match?.[1];
      return key ? (elements[key] ?? null) : null;
    },
  };

  return { root, elements };
}

describe("demo view", () => {
  it("should render initial config, status, cache badges, and update during mock load and recording", async () => {
    const { root, elements } = createFakeDom();
    const controller = createDemoController({
      initialConfig: { mode: "mock", cacheEnabled: false },
      mockOptions: { chunkDelayMs: 0, micIntervalMs: 5 },
    });

    const dispose = mountDemoView(root, controller);

    expect(elements["mode"]?.value).toBe("mock");
    expect(elements["status-badge"]?.textContent).toBe("Idle");
    expect(elements["record-btn"]?.textContent).toBe("Start recording");
    expect(elements["error-banner"]?.hidden).toBe(true);
    expect(elements["load-btn"]?.hidden).toBe(false);
    expect(elements["asset-wasm"]?.getAttribute("data-asset-status")).toBe("idle");
    expect(elements["asset-model"]?.getAttribute("data-asset-status")).toBe("idle");
    expect(elements["asset-vad"]?.getAttribute("data-asset-status")).toBe("skipped");

    // Load model via button
    elements["load-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["status-badge"]?.textContent).toBe("Ready");
    });
    expect(elements["load-btn"]?.hidden).toBe(true);
    expect(elements["asset-wasm"]?.getAttribute("data-asset-status")).toBe("loaded");
    expect(elements["asset-wasm"]?.textContent).toBe("WASM: Loaded");
    expect(elements["asset-model"]?.getAttribute("data-asset-status")).toBe("loaded");
    expect(elements["asset-model"]?.textContent).toBe("Model: Loaded");
    expect(elements["asset-vad"]?.getAttribute("data-asset-status")).toBe("skipped");
    expect(elements["asset-vad"]?.textContent).toBe("VAD: Skipped");
    expect(elements["cache-wasm"]?.textContent).toBe("Network (uncached)");
    expect(elements["progress-bar"]?.value).toBe(100);

    // Start recording
    elements["record-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["record-btn"]?.textContent).toBe("Stop recording");
    });
    expect(elements["record-btn"]?.getAttribute("aria-pressed")).toBe("true");

    await vi.waitFor(() => {
      expect(elements["history-output"]?.textContent).toContain("Testing");
    });

    // Stop recording
    elements["record-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["record-btn"]?.textContent).toBe("Start recording");
    });
    expect(elements["final-output"]?.textContent).toContain("Testing");
    expect(elements["history-output"]?.textContent).toContain("Testing");
    expect(elements["segments-output"]?.textContent).toContain("[0.0s - ");
    expect(elements["events-panel"]?.hidden).toBe(true);

    // Toggle full model & VAD events view
    if (elements["full-events-toggle"]) {
      elements["full-events-toggle"].checked = true;
      elements["full-events-toggle"].dispatch("change");
    }
    expect(elements["events-panel"]?.hidden).toBe(false);
    expect(elements["events-output"]?.textContent).toContain("Partial | model");

    // Reset transcript
    elements["reset-btn"]?.dispatch("click");
    expect(elements["final-output"]?.textContent).toBe("No transcript yet.");
    expect(elements["history-output"]?.textContent).toBe("No completed sentences yet.");
    expect(elements["events-output"]?.textContent).toBe("No model or VAD events yet.");
    expect(elements["segments-output"]?.textContent).toBe("No segments yet.");

    dispose();
    await controller.destroy();
  });

  it("should bind file upload transcription, config apply, error banners, and clear cache", async () => {
    const { root, elements } = createFakeDom();
    const controller = createDemoController({
      initialConfig: { mode: "mock", cacheEnabled: false },
      mockOptions: { chunkDelayMs: 0 },
    });

    const dispose = mountDemoView(root, controller);

    // File upload transcription
    const fakeFile = Object.assign(new Blob([new Uint8Array(2400)], { type: "audio/wav" }), {
      name: "clip.wav",
    });
    if (elements["file-input"]) {
      elements["file-input"].files = [fakeFile];
    }
    elements["transcribe-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["final-output"]?.textContent).toContain("Offline mock transcript");
    });
    expect(elements["segments-output"]?.textContent).toContain("Offline mock transcript");

    // Switch to live mode with invalid URL -> error banner visible & load button reappears
    if (elements["mode"] && elements["wasm-url"]) {
      elements["mode"].value = "live";
      elements["wasm-url"].value = "bad-url";
    }
    elements["apply-config"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(controller.getState().config.mode).toBe("live");
      expect(elements["load-btn"]?.hidden).toBe(false);
    });
    expect(elements["asset-wasm"]?.getAttribute("data-asset-status")).toBe("idle");

    elements["load-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["error-banner"]?.hidden).toBe(false);
    });
    expect(elements["error-title"]?.textContent).toBe("Invalid configuration");
    expect(elements["error-detail"]?.textContent).toContain("WASM URL");

    // Clear cache button resets cache badges, asset indicators, load button, and banner
    elements["clear-cache-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["error-banner"]?.hidden).toBe(true);
    });
    expect(elements["error-banner"]?.getAttribute("data-error-code")).toBe("");
    expect(elements["cache-wasm"]?.textContent).toBe("Idle");
    expect(elements["load-btn"]?.hidden).toBe(false);
    expect(elements["asset-wasm"]?.getAttribute("data-asset-status")).toBe("idle");

    dispose();
    await controller.destroy();
  });

  it("should apply, validate, and clear context biasing before and during live listening", async () => {
    const { root, elements } = createFakeDom();
    const controller = createDemoController({
      initialConfig: { mode: "mock", cacheEnabled: false },
      mockOptions: { chunkDelayMs: 0, micIntervalMs: 5 },
    });

    const dispose = mountDemoView(root, controller);
    expect(elements["context-summary"]?.textContent).toBe("Context biasing: off");

    // Invalid score shows inline error without mutating active context
    if (elements["context-title"] && elements["context-score"]) {
      elements["context-title"].value = "twoBoots Scribe";
      elements["context-score"].value = "-2";
    }
    elements["apply-context-btn"]?.dispatch("click");
    expect(elements["context-error"]?.hidden).toBe(false);
    expect(elements["context-error"]?.textContent).toContain("non-negative");
    expect(controller.getState().context).toBeNull();

    // Valid context before listening updates summary and clears error
    if (elements["context-score"] && elements["context-description"]) {
      elements["context-score"].value = "1.8";
      elements["context-description"].value = "TinyASR WebAssembly";
    }
    elements["apply-context-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["context-summary"]?.textContent).toBe(
        "Active: title, description (score 1.8)",
      );
    });
    expect(elements["context-error"]?.hidden).toBe(true);

    // Start recording and update context live without stopping listening
    elements["record-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(controller.getState().scribe.isListening).toBe(true);
    });

    if (elements["context-caption"]) {
      elements["context-caption"].value = "Live session";
    }
    elements["apply-context-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["context-summary"]?.textContent).toBe(
        "Active: title, description, caption (score 1.8)",
      );
    });
    expect(controller.getState().scribe.isListening).toBe(true);

    // Clear context resets inputs and active context while remaining listening
    elements["clear-context-btn"]?.dispatch("click");
    await vi.waitFor(() => {
      expect(elements["context-summary"]?.textContent).toBe("Context biasing: off");
    });
    expect(elements["context-title"]?.value).toBe("");
    expect(controller.getState().context).toBeNull();
    expect(controller.getState().scribe.isListening).toBe(true);

    dispose();
    await controller.destroy();
  });
});
