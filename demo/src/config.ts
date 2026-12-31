export const DEFAULT_WASM_URL = "https://dkaraush.github.io/tinyasr/web/tinyasr.wasm";
export const DEFAULT_MODEL_URL =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-es-it-pt.tzf.gz";
export const DEFAULT_VAD_URL =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz";
export const DEFAULT_WORKER_URL = "./worker.js";

export type DemoMode = "live" | "mock";

export interface DemoConfig {
  mode: DemoMode;
  wasmUrl: string;
  modelUrl: string;
  vadUrl: string;
  workerUrl: string;
  language: string;
  cacheEnabled: boolean;
}

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const RELATIVE_PATH_PATTERN = /^(\/|\.\.?\/)/;

function isValidAssetUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return false;
  }

  if (RELATIVE_PATH_PATTERN.test(trimmed)) {
    try {
      const resolved = new URL(trimmed, "https://scribe.local");
      return ALLOWED_PROTOCOLS.has(resolved.protocol);
    } catch {
      return false;
    }
  }

  try {
    const parsed = new URL(trimmed);
    return ALLOWED_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

export function createDefaultDemoConfig(overrides: Partial<DemoConfig> = {}): DemoConfig {
  return {
    mode: "live",
    wasmUrl: DEFAULT_WASM_URL,
    modelUrl: DEFAULT_MODEL_URL,
    vadUrl: DEFAULT_VAD_URL,
    workerUrl: DEFAULT_WORKER_URL,
    language: "en",
    cacheEnabled: true,
    ...overrides,
  };
}

export function validateDemoConfig(config: DemoConfig): string | null {
  if (config.mode === "mock") {
    return null;
  }

  if (!isValidAssetUrl(config.wasmUrl)) {
    return "Invalid WASM URL. Enter an http(s) URL or a relative path (e.g. ./tinyasr.wasm).";
  }

  if (!isValidAssetUrl(config.modelUrl)) {
    return "Invalid model URL. Enter an http(s) URL or a relative path to a .tzf.gz model pack.";
  }

  if (config.vadUrl.trim().length > 0 && !isValidAssetUrl(config.vadUrl)) {
    return "Invalid VAD URL. Enter an http(s) URL, a relative path, or leave it blank.";
  }

  if (config.workerUrl.trim().length > 0 && !isValidAssetUrl(config.workerUrl)) {
    return "Invalid worker URL. Enter an http(s) URL, a relative path, or leave it blank.";
  }

  return null;
}
