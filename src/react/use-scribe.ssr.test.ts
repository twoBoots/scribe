import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useScribe } from "./use-scribe.js";
import type { UseScribeReturn } from "./use-scribe.js";

describe("useScribe (SSR)", () => {
  it("should render idle state via renderToString without browser globals or instantiating runtimes", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof Worker).toBe("undefined");

    const runtimeFactory = vi.fn(() => {
      throw new Error("runtimeFactory should not be called during SSR");
    });
    const micCaptureFactory = vi.fn(() => {
      throw new Error("micCaptureFactory should not be called during SSR");
    });
    let captured!: UseScribeReturn;

    function SsrComponent() {
      captured = useScribe({
        wasmUrl: "https://cdn.example.com/tinyasr.wasm",
        modelUrl: "https://cdn.example.com/en.tzf.gz",
        runtimeFactory,
        micCaptureFactory,
      });
      return createElement("span", null, `${captured.status}:${captured.isReady}`);
    }

    const html = renderToString(createElement(SsrComponent));

    expect(html).toContain("idle:false");
    expect(captured.status).toBe("idle");
    expect(captured.isReady).toBe(false);
    expect(captured.isListening).toBe(false);
    expect(captured.isLoading).toBe(false);
    expect(captured.progress).toBeNull();
    expect(captured.partialTranscript).toBe("");
    expect(captured.transcript).toBe("");
    expect(captured.segments).toEqual([]);
    expect(captured.error).toBeNull();
    expect(runtimeFactory).not.toHaveBeenCalled();
    expect(micCaptureFactory).not.toHaveBeenCalled();
  });
});
