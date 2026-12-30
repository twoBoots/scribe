import { describe, expect, it } from "vitest";
import {
  ScribeError,
  createAssetLoadError,
  createEngineInitError,
  createInvalidStateError,
  createPermissionDeniedError,
  createTranscriptionError,
  createUnsupportedEnvironmentError,
  type ScribeErrorCode,
  type ScribeStatus,
} from "../../src/core/index.js";
import {
  CACHE_LABELS,
  STATUS_LABELS,
  formatBytes,
  formatProgress,
  formatScribeError,
} from "./messages.js";

const EM_DASH = "\u2014";
const US_IZE_PATTERN = /\b(initializ|finaliz|recogniz|optimiz|categoriz|prioritiz|normaliz)/i;

describe("demo messages", () => {
  it("should provide concise labels for every ScribeStatus", () => {
    const statuses: ScribeStatus[] = [
      "idle",
      "loading",
      "ready",
      "listening",
      "transcribing",
      "error",
    ];

    for (const status of statuses) {
      const label = STATUS_LABELS[status];
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toContain(EM_DASH);
      expect(label).not.toMatch(US_IZE_PATTERN);
    }
  });

  it("should provide concise labels for cache status indicators", () => {
    for (const label of Object.values(CACHE_LABELS)) {
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toContain(EM_DASH);
      expect(label).not.toMatch(US_IZE_PATTERN);
    }
  });

  it("should map every ScribeErrorCode to actionable, speak-like-me copy with Australian English", () => {
    const cases: Array<{ code: ScribeErrorCode; error: ScribeError; expectedText: RegExp }> = [
      {
        code: "PERMISSION_DENIED",
        error: createPermissionDeniedError(),
        expectedText: /microphone/i,
      },
      {
        code: "UNSUPPORTED_ENVIRONMENT",
        error: createUnsupportedEnvironmentError("Web Audio API missing"),
        expectedText: /browser/i,
      },
      {
        code: "ASSET_LOAD_FAILED",
        error: createAssetLoadError("https://example.com/tinyasr.wasm"),
        expectedText: /URL|network|CORS/i,
      },
      {
        code: "ENGINE_INIT_FAILED",
        error: createEngineInitError(new Error("WASM init error")),
        expectedText: /initialise/i,
      },
      {
        code: "TRANSCRIPTION_FAILED",
        error: createTranscriptionError(new Error("Decode failed")),
        expectedText: /audio|transcrib/i,
      },
      {
        code: "INVALID_STATE",
        error: createInvalidStateError("Busy"),
        expectedText: /reset|wait|ready/i,
      },
    ];

    for (const testCase of cases) {
      const formatted = formatScribeError(testCase.error);
      expect(formatted.code).toBe(testCase.code);
      expect(formatted.title.length).toBeGreaterThan(0);
      expect(`${formatted.title} ${formatted.detail}`).toMatch(testCase.expectedText);
      expect(formatted.title).not.toContain(EM_DASH);
      expect(formatted.detail).not.toContain(EM_DASH);
      expect(formatted.title).not.toMatch(US_IZE_PATTERN);
      expect(formatted.detail).not.toMatch(US_IZE_PATTERN);
    }
  });

  it("should format unknown Error and non-Error values safely", () => {
    const fromError = formatScribeError(new Error("Socket closed"));
    expect(fromError.code).toBe("UNKNOWN");
    expect(fromError.detail).toContain("Socket closed");
    expect(fromError.detail).not.toContain(EM_DASH);

    const fromString = formatScribeError("Unexpected failure");
    expect(fromString.code).toBe("UNKNOWN");
    expect(fromString.detail).toContain("Unexpected failure");

    const fromEmpty = formatScribeError(null);
    expect(fromEmpty.code).toBe("UNKNOWN");
    expect(fromEmpty.detail.length).toBeGreaterThan(0);
  });

  it("should format byte counts and download progress cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(1_572_864)).toBe("1.5 MB");

    expect(formatProgress(null)).toBe("Idle");
    expect(
      formatProgress({
        asset: "model",
        loaded: 512 * 1024,
        total: 1024 * 1024,
        ratio: 0.5,
      }),
    ).toBe("Model: 50% (512.0 KB / 1.0 MB)");
    expect(
      formatProgress({
        asset: "wasm",
        loaded: 1024,
        total: null,
        ratio: null,
      }),
    ).toBe("WASM: 1.0 KB");
  });
});
