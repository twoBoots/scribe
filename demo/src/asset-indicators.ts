import type { AssetKind, ScribeState } from "../../src/core/index.js";

export type AssetLoadStatus = "idle" | "loading" | "loaded" | "error" | "skipped";

export interface AssetIndicators {
  wasm: AssetLoadStatus;
  model: AssetLoadStatus;
  vad: AssetLoadStatus;
}

export interface AssetIndicatorUrls {
  wasmUrl: string;
  modelUrl: string;
  vadUrl?: string;
}

export function createInitialAssetIndicators(hasVad: boolean): AssetIndicators {
  return {
    wasm: "idle",
    model: "idle",
    vad: hasVad ? "idle" : "skipped",
  };
}

function detectFailedAsset(
  prev: AssetIndicators,
  message: string,
  urls: AssetIndicatorUrls,
  hasVad: boolean,
): AssetKind {
  const candidates: Array<{ asset: AssetKind; url: string }> = [];
  const wasmUrl = urls.wasmUrl.trim();
  const modelUrl = urls.modelUrl.trim();
  const vadUrl = urls.vadUrl?.trim() ?? "";

  if (wasmUrl.length > 0) {
    candidates.push({ asset: "wasm", url: wasmUrl });
  }
  if (modelUrl.length > 0) {
    candidates.push({ asset: "model", url: modelUrl });
  }
  if (hasVad && vadUrl.length > 0) {
    candidates.push({ asset: "vad", url: vadUrl });
  }

  candidates.sort((a, b) => b.url.length - a.url.length);
  for (const candidate of candidates) {
    if (message.includes(candidate.url)) {
      return candidate.asset;
    }
  }

  if (hasVad && (prev.vad === "loading" || (prev.wasm === "loaded" && prev.model === "loaded"))) {
    return "vad";
  }
  if (prev.model === "loading" || prev.wasm === "loaded") {
    return "model";
  }
  return "wasm";
}

export function reduceAssetIndicators(
  prev: AssetIndicators,
  state: ScribeState,
  urls: AssetIndicatorUrls,
): AssetIndicators {
  const hasVad = Boolean(urls.vadUrl?.trim());
  const vadIdle: AssetLoadStatus = hasVad ? "idle" : "skipped";

  if (state.isReady) {
    return {
      wasm: "loaded",
      model: "loaded",
      vad: hasVad ? "loaded" : "skipped",
    };
  }

  if (state.status === "idle") {
    return createInitialAssetIndicators(hasVad);
  }

  if (state.status === "loading") {
    const { progress } = state;
    if (!progress) {
      return { wasm: "loading", model: "idle", vad: vadIdle };
    }
    const currentStatus: AssetLoadStatus = progress.ratio === 1 ? "loaded" : "loading";
    if (progress.asset === "wasm") {
      return { wasm: currentStatus, model: "idle", vad: vadIdle };
    }
    if (progress.asset === "model") {
      return { wasm: "loaded", model: currentStatus, vad: vadIdle };
    }
    return { wasm: "loaded", model: "loaded", vad: hasVad ? currentStatus : "skipped" };
  }

  if (state.status === "error") {
    const code = state.error?.code;
    if (code === "ASSET_LOAD_FAILED") {
      const failed = detectFailedAsset(prev, state.error?.message ?? "", urls, hasVad);
      if (failed === "vad") {
        return { wasm: "loaded", model: "loaded", vad: "error" };
      }
      if (failed === "model") {
        return { wasm: "loaded", model: "error", vad: vadIdle };
      }
      return { wasm: "error", model: "idle", vad: vadIdle };
    }
    if (code === "ENGINE_INIT_FAILED") {
      return {
        wasm: "error",
        model: "error",
        vad: hasVad ? "error" : "skipped",
      };
    }
  }

  return {
    wasm: prev.wasm,
    model: prev.model,
    vad: hasVad ? prev.vad : "skipped",
  };
}
