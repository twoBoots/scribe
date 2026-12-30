import { describe, expect, it } from "vitest";
import { ScribeError, isScribeError, useScribe } from "./index.js";
import { useScribe as directUseScribe } from "./use-scribe.js";

describe("svelte-adapter entrypoint", () => {
  it("should export useScribe and core error helpers from src/svelte/index.ts", () => {
    expect(useScribe).toBe(directUseScribe);
    expect(typeof ScribeError).toBe("function");
    expect(typeof isScribeError).toBe("function");
  });
});
