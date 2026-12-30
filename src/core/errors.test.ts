import { describe, expect, it } from "vitest";
import {
  ScribeError,
  createAssetLoadError,
  createEngineInitError,
  createInvalidStateError,
  createPermissionDeniedError,
  createTranscriptionError,
  createUnsupportedEnvironmentError,
  isScribeError,
} from "./errors.js";

describe("ScribeError", () => {
  it("should construct an Error subclass with code, message, name, and optional cause", () => {
    const rootCause = new Error("network timeout");
    const error = new ScribeError("ASSET_LOAD_FAILED", "Failed to fetch model", {
      cause: rootCause,
    });

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ScribeError);
    expect(error.name).toBe("ScribeError");
    expect(error.code).toBe("ASSET_LOAD_FAILED");
    expect(error.message).toBe("Failed to fetch model");
    expect(error.cause).toBe(rootCause);
  });

  it("should identify ScribeError instances via isScribeError type guard", () => {
    const scribeErr = new ScribeError("INVALID_STATE", "Already destroyed");
    expect(isScribeError(scribeErr)).toBe(true);
    expect(isScribeError(new Error("plain"))).toBe(false);
    expect(isScribeError("not an error")).toBe(false);
    expect(isScribeError(null)).toBe(false);
  });

  it("should create typed errors via helper factories", () => {
    const cause = new Error("underlying");

    expect(createUnsupportedEnvironmentError("Worker API unavailable").code).toBe(
      "UNSUPPORTED_ENVIRONMENT",
    );
    expect(createPermissionDeniedError(cause).code).toBe("PERMISSION_DENIED");
    expect(createPermissionDeniedError(cause).cause).toBe(cause);
    expect(createAssetLoadError("https://example.com/model.tzf.gz", cause).code).toBe(
      "ASSET_LOAD_FAILED",
    );
    expect(createEngineInitError(cause).code).toBe("ENGINE_INIT_FAILED");
    expect(createTranscriptionError(cause).code).toBe("TRANSCRIPTION_FAILED");
    expect(createInvalidStateError("Cannot start after destroy").code).toBe("INVALID_STATE");
  });
});
