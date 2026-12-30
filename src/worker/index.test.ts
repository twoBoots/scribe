import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkerOutboundMessage, WorkerRequestMessage } from "../core/worker-runtime.js";
import {
  attachTinyAsrWorker,
  createTinyAsrWorkerHandler,
  isDedicatedWorkerGlobal,
  type TinyAsrWorkerScope,
} from "./index.js";
import type { TinyAsrEngine } from "./wasm-engine.js";

function createMockEngine(): TinyAsrEngine {
  return {
    init: vi.fn(async () => {}),
    startStream: vi.fn(async () => {}),
    pushAudio: vi.fn(async () => "hi"),
    stopStream: vi.fn(async () => ({
      transcript: "hi there",
      segments: [{ text: "hi there", isFinal: true }],
    })),
    transcribeBuffer: vi.fn(async () => ({
      transcript: "hi there",
      segments: [{ text: "hi there", isFinal: true }],
    })),
    dispose: vi.fn(async () => {}),
  };
}

describe("worker entrypoint (src/worker/index.ts)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should be safely importable in Node without worker globals and report non-worker scope", () => {
    expect(isDedicatedWorkerGlobal()).toBe(false);
    expect(typeof createTinyAsrWorkerHandler).toBe("function");
    expect(typeof attachTinyAsrWorker).toBe("function");
  });

  it("should attach onmessage/postMessage to a worker scope and clean up on detach", async () => {
    const outbound: WorkerOutboundMessage[] = [];
    const engine = createMockEngine();
    const scope: TinyAsrWorkerScope = {
      onmessage: null,
      postMessage: (msg) => {
        outbound.push(msg);
      },
    };

    const detach = attachTinyAsrWorker(scope, {
      engineFactory: () => engine,
      decompress: async (buf) => buf,
    });

    expect(typeof scope.onmessage).toBe("function");

    scope.onmessage?.({
      data: {
        type: "init",
        id: 1,
        wasm: new ArrayBuffer(4),
        model: new ArrayBuffer(4),
      },
    } as MessageEvent<WorkerRequestMessage>);

    await vi.waitFor(() => {
      expect(outbound).toEqual([{ type: "ready", id: 1 }]);
    });

    await detach();
    expect(scope.onmessage).toBeNull();
    expect(engine.dispose).toHaveBeenCalledTimes(1);
  });

  it("should detect a dedicated worker global when self.postMessage exists without window", () => {
    class FakeWorkerGlobalScope {
      onmessage: ((event: MessageEvent<WorkerRequestMessage>) => void) | null = null;
      postMessage(): void {}
    }
    const fakeSelf = new FakeWorkerGlobalScope();
    vi.stubGlobal("WorkerGlobalScope", FakeWorkerGlobalScope);
    vi.stubGlobal("self", fakeSelf);
    vi.stubGlobal("window", undefined);

    expect(isDedicatedWorkerGlobal()).toBe(true);

    vi.stubGlobal("window", {});
    expect(isDedicatedWorkerGlobal()).toBe(false);

    vi.stubGlobal("window", undefined);
    vi.stubGlobal("WorkerGlobalScope", undefined);
    expect(isDedicatedWorkerGlobal()).toBe(true);
  });

  it("should auto-attach to self.onmessage when evaluated in a dedicated worker global", async () => {
    class FakeWorkerGlobalScope {
      onmessage: ((event: MessageEvent<WorkerRequestMessage>) => void) | null = null;
      postMessage = vi.fn();
    }
    const fakeSelf = new FakeWorkerGlobalScope();
    vi.stubGlobal("WorkerGlobalScope", FakeWorkerGlobalScope);
    vi.stubGlobal("self", fakeSelf);
    vi.stubGlobal("window", undefined);

    vi.resetModules();
    await import("./index.js");

    expect(typeof fakeSelf.onmessage).toBe("function");
  });
});
