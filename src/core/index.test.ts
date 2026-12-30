import { describe, expect, it } from "vitest";
import { SCRIBE_SAMPLE_RATE as rootSampleRate } from "../index.js";
import { SCRIBE_SAMPLE_RATE } from "./index.js";

describe("scribe-core entrypoint", () => {
  it("should export the 16 kHz TinyASR target sample rate from core and root", () => {
    expect(SCRIBE_SAMPLE_RATE).toBe(16_000);
    expect(rootSampleRate).toBe(16_000);
  });
});
