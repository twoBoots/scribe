import { describe, expect, it } from "vitest";
import { useScribe } from "./index.js";
import type {
  DownloadProgress,
  ScribeAudioInput,
  ScribeErrorCode,
  ScribeErrorLike,
  ScribeOptions,
  ScribeState,
  ScribeStatus,
  TranscriptSegment,
  TranscriptionResult,
  UseScribeOptions,
  UseScribeReturn,
} from "./index.js";
import { useScribe as directUseScribe } from "./use-scribe.js";

describe("react-adapter entrypoint", () => {
  it("should export useScribe and TypeScript types from the react barrel", () => {
    expect(useScribe).toBe(directUseScribe);

    // Compile-time type checks for re-exported types
    const status: ScribeStatus = "idle";
    const errorCode: ScribeErrorCode = "INVALID_STATE";
    const progress: DownloadProgress | null = null;
    const segments: TranscriptSegment[] = [];
    const audioInput: ScribeAudioInput = new Float32Array(0);
    const result: TranscriptionResult = { transcript: "", segments };
    const options: UseScribeOptions = {
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
    };
    const coreOptions: ScribeOptions = options;
    const state: ScribeState = {
      status,
      isReady: false,
      isListening: false,
      isLoading: false,
      progress,
      partialTranscript: "",
      transcript: "",
      segments,
      events: [],
      error: null,
    };
    const errorLike: ScribeErrorLike | null = state.error;
    const hookReturnCheck: (opts: UseScribeOptions) => UseScribeReturn = useScribe;

    expect(status).toBe("idle");
    expect(errorCode).toBe("INVALID_STATE");
    expect(audioInput).toBeInstanceOf(Float32Array);
    expect(result.transcript).toBe("");
    expect(coreOptions.wasmUrl).toBe(options.wasmUrl);
    expect(errorLike).toBeNull();
    expect(hookReturnCheck).toBe(directUseScribe);
  });
});
