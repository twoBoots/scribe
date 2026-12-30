import { describe, expect, it } from "vitest";
import {
  SCRIBE_SAMPLE_RATE as rootSampleRate,
  createScribe as rootCreateScribe,
} from "../index.js";
import { SCRIBE_SAMPLE_RATE, createScribe } from "./index.js";

describe("scribe-core entrypoint", () => {
  it("should export core APIs from both core and root entrypoints", () => {
    expect(SCRIBE_SAMPLE_RATE).toBe(16_000);
    expect(rootSampleRate).toBe(16_000);
    expect(createScribe).toBe(rootCreateScribe);
  });
});
