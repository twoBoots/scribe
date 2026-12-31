import {
  isScribeError,
  type AssetKind,
  type DownloadProgress,
  type ScribeErrorCode,
  type ScribeStatus,
} from "../../src/core/index.js";
import type { AssetLoadStatus } from "./asset-indicators.js";

export type CacheIndicator = "idle" | "hit" | "miss" | "unavailable";

export interface FormattedScribeError {
  title: string;
  detail: string;
  code: ScribeErrorCode | "UNKNOWN";
}

export const STATUS_LABELS: Record<ScribeStatus, string> = {
  idle: "Idle",
  loading: "Loading model",
  ready: "Ready",
  listening: "Listening",
  transcribing: "Transcribing",
  error: "Error",
};

export const CACHE_LABELS: Record<CacheIndicator, string> = {
  idle: "Idle",
  hit: "Cache hit",
  miss: "Network (cached)",
  unavailable: "Network (no Cache API)",
};

export const ASSET_STATUS_LABELS: Record<AssetLoadStatus, string> = {
  idle: "Idle",
  loading: "Loading",
  loaded: "Loaded",
  error: "Error",
  skipped: "Skipped",
};

const ASSET_LABELS: Record<AssetKind, string> = {
  wasm: "WASM",
  model: "Model",
  vad: "VAD",
};

const ERROR_COPY: Record<ScribeErrorCode, { title: string; detail: string }> = {
  PERMISSION_DENIED: {
    title: "Microphone access blocked",
    detail: "Allow microphone access in your browser site settings, then retry recording.",
  },
  UNSUPPORTED_ENVIRONMENT: {
    title: "Browser API unavailable",
    detail:
      "This browser lacks required Web Audio, MediaDevices, or Worker APIs. Use a current Chromium, Firefox, or Safari release, or switch to offline mock mode.",
  },
  ASSET_LOAD_FAILED: {
    title: "Asset download failed",
    detail:
      "Check the WASM and model URLs, verify CORS headers and network access, or switch to offline mock mode.",
  },
  ENGINE_INIT_FAILED: {
    title: "Engine failed to initialise",
    detail:
      "Verify the WASM binary and .tzf.gz model pack match TinyASR expectations, then clear cache and reload.",
  },
  TRANSCRIPTION_FAILED: {
    title: "Transcription failed",
    detail: "Confirm the audio format is supported by this browser and retry.",
  },
  INVALID_STATE: {
    title: "Action unavailable right now",
    detail: "Wait for the current operation to finish or reset the session before retrying.",
  },
};

export function formatScribeError(error: unknown): FormattedScribeError {
  if (isScribeError(error)) {
    const template = ERROR_COPY[error.code];
    return {
      code: error.code,
      title: template.title,
      detail: template.detail,
    };
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return {
      code: "UNKNOWN",
      title: "Unexpected error",
      detail: error.message.trim(),
    };
  }

  if (typeof error === "string" && error.trim().length > 0) {
    return {
      code: "UNKNOWN",
      title: "Unexpected error",
      detail: error.trim(),
    };
  }

  return {
    code: "UNKNOWN",
    title: "Unexpected error",
    detail: "Reset the playground and retry.",
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatProgress(progress: DownloadProgress | null): string {
  if (!progress) {
    return "Idle";
  }

  const label = ASSET_LABELS[progress.asset];
  if (progress.total !== null && progress.ratio !== null) {
    const pct = Math.round(Math.min(1, Math.max(0, progress.ratio)) * 100);
    return `${label}: ${pct}% (${formatBytes(progress.loaded)} / ${formatBytes(progress.total)})`;
  }

  return `${label}: ${formatBytes(progress.loaded)}`;
}
