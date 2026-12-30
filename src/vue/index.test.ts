import { describe, expect, it } from "vitest";
import {
  useScribe,
  type DownloadProgress,
  type ScribeAudioInput,
  type ScribeErrorCode,
  type ScribeErrorLike,
  type ScribeOptions,
  type ScribeStatus,
  type TranscriptSegment,
  type TranscriptionResult,
  type UseScribeOptions,
  type UseScribeReturn,
} from "./index.js";
import { useScribe as directUseScribe } from "./use-scribe.js";

describe("vue-adapter entrypoint", () => {
  it("should export useScribe and public TypeScript types from src/vue/index.ts", async () => {
    expect(useScribe).toBe(directUseScribe);

    const options: UseScribeOptions = {
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
    };
    const coreOptions: ScribeOptions = options;
    const status: ScribeStatus = "idle";
    const errorCode: ScribeErrorCode = "UNSUPPORTED_ENVIRONMENT";
    const progress: DownloadProgress | null = null;
    const segment: TranscriptSegment = { text: "hi", isFinal: true };
    const result: TranscriptionResult = { transcript: "hi", segments: [segment] };
    const audioInput: ScribeAudioInput = new Float32Array([0]);
    const error: ScribeErrorLike | null = null;
    const instance: UseScribeReturn = useScribe(coreOptions);

    expect(instance.status.value).toBe(status);
    expect(errorCode).toBe("UNSUPPORTED_ENVIRONMENT");
    expect(progress).toBeNull();
    expect(result.transcript).toBe("hi");
    expect(audioInput).toBeInstanceOf(Float32Array);
    expect(error).toBeNull();

    await instance.destroy();
  });
});
