import type { ScribeErrorCode } from "./types.js";

export class ScribeError extends Error {
  readonly code: ScribeErrorCode;

  constructor(code: ScribeErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ScribeError";
    this.code = code;
  }
}

export function isScribeError(value: unknown): value is ScribeError {
  return value instanceof ScribeError;
}

export function createUnsupportedEnvironmentError(detail: string): ScribeError {
  return new ScribeError("UNSUPPORTED_ENVIRONMENT", `Unsupported environment: ${detail}`);
}

export function createPermissionDeniedError(cause?: unknown): ScribeError {
  return new ScribeError("PERMISSION_DENIED", "Microphone permission was denied.", {
    cause,
  });
}

export function createAssetLoadError(url: string, cause?: unknown): ScribeError {
  return new ScribeError("ASSET_LOAD_FAILED", `Failed to load TinyASR asset from ${url}.`, {
    cause,
  });
}

export function createEngineInitError(cause?: unknown): ScribeError {
  return new ScribeError("ENGINE_INIT_FAILED", "Failed to initialize TinyASR runtime.", {
    cause,
  });
}

export function createTranscriptionError(cause?: unknown): ScribeError {
  return new ScribeError("TRANSCRIPTION_FAILED", "TinyASR transcription failed.", {
    cause,
  });
}

export function createInvalidStateError(detail: string): ScribeError {
  return new ScribeError("INVALID_STATE", detail);
}
