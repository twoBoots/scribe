import { describe, expect, it, vi } from "vitest";
import { createWasmTinyAsrEngine, type TinyAsrWasmExports } from "./wasm-engine.js";

interface MockWasmHarness {
  memory: WebAssembly.Memory;
  allocated: Set<number>;
  freedStrings: number[];
  disposedHandles: number[];
  exports: TinyAsrWasmExports;
  writeCString: (text: string) => number;
  instantiate: (
    wasm: ArrayBuffer,
    imports: WebAssembly.Imports,
  ) => Promise<WebAssembly.WebAssemblyInstantiatedSource>;
}

function createMockWasmHarness(overrides: Partial<TinyAsrWasmExports> = {}): MockWasmHarness {
  const memory = new WebAssembly.Memory({ initial: 4 });
  const allocated = new Set<number>();
  const freedStrings: number[] = [];
  const disposedHandles: number[] = [];
  let nextPtr = 64;

  const alloc = vi.fn((byteLength: number): number => {
    const size = Math.max(1, byteLength);
    // Align to 8 bytes
    const ptr = (nextPtr + 7) & ~7;
    nextPtr = ptr + size + 8;
    allocated.add(ptr);
    return ptr;
  });

  const free = vi.fn((ptr: number): void => {
    allocated.delete(ptr);
  });

  const writeCString = (text: string): number => {
    const bytes = new TextEncoder().encode(text);
    const ptr = alloc(bytes.byteLength + 1);
    const view = new Uint8Array(memory.buffer);
    view.set(bytes, ptr);
    view[ptr + bytes.byteLength] = 0;
    return ptr;
  };

  const exports: TinyAsrWasmExports = {
    memory,
    alloc,
    free,
    tinyasr_init: vi.fn(() => 42),
    tinyasr_init_vad: vi.fn(() => 0),
    tinyasr_reset: vi.fn(() => 0),
    tinyasr_feed: vi.fn(() => 0),
    tinyasr_get_partial: vi.fn(() => writeCString("hello")),
    tinyasr_finalize: vi.fn(() => writeCString("hello world")),
    tinyasr_transcribe: vi.fn(() =>
      writeCString(
        JSON.stringify({
          transcript: "full buffer text",
          segments: [{ text: "full buffer text", startMs: 0, endMs: 1200, isFinal: true }],
        }),
      ),
    ),
    tinyasr_free_string: vi.fn((ptr: number) => {
      freedStrings.push(ptr);
      allocated.delete(ptr);
    }),
    tinyasr_dispose: vi.fn((handle: number) => {
      disposedHandles.push(handle);
    }),
    ...overrides,
  };

  const instantiate = vi.fn(async () => ({
    module: {} as WebAssembly.Module,
    instance: { exports: exports as unknown as WebAssembly.Exports } as WebAssembly.Instance,
  }));

  return {
    memory,
    allocated,
    freedStrings,
    disposedHandles,
    exports,
    writeCString,
    instantiate,
  };
}

describe("createWasmTinyAsrEngine", () => {
  it("should instantiate WASM, initialize model and language, and free temporary allocations", async () => {
    const harness = createMockWasmHarness();
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

    const wasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d]).buffer;
    const model = new Uint8Array([1, 2, 3, 4, 5]).buffer;

    await engine.init({ wasm, model, language: "en" });

    expect(harness.instantiate).toHaveBeenCalledTimes(1);
    expect(harness.exports.tinyasr_init).toHaveBeenCalledTimes(1);
    const [modelPtr, modelLen, langPtr, langLen] = (
      harness.exports.tinyasr_init as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [number, number, number, number];
    expect(modelPtr).toBeGreaterThan(0);
    expect(modelLen).toBe(5);
    expect(langPtr).toBeGreaterThan(0);
    expect(langLen).toBe(2);
    // All temporary allocations must be freed
    expect(harness.allocated.size).toBe(0);
  });

  it("should support malloc fallback when alloc export is absent", async () => {
    const harness = createMockWasmHarness();
    const malloc = harness.exports.alloc;
    delete harness.exports.alloc;
    harness.exports.malloc = malloc;

    const engine = createWasmTinyAsrEngine({
      instantiate: async () =>
        ({ exports: harness.exports as unknown as WebAssembly.Exports }) as WebAssembly.Instance,
    });

    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([9, 8]).buffer });
    expect(malloc).toHaveBeenCalled();
    expect(harness.allocated.size).toBe(0);
  });

  it("should throw a descriptive error listing missing required exports", async () => {
    const harness = createMockWasmHarness();
    const brokenExports = { memory: harness.memory } as unknown as WebAssembly.Exports;

    const engine = createWasmTinyAsrEngine({
      instantiate: async () => ({
        instance: { exports: brokenExports } as WebAssembly.Instance,
        module: {} as WebAssembly.Module,
      }),
    });

    await expect(
      engine.init({ wasm: new ArrayBuffer(4), model: new ArrayBuffer(4) }),
    ).rejects.toThrow(/missing required exports.*tinyasr_init/i);
  });

  it("should throw and free memory when tinyasr_init returns a non-positive handle", async () => {
    const harness = createMockWasmHarness({
      tinyasr_init: vi.fn(() => 0),
    });
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

    await expect(
      engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1, 2, 3]).buffer }),
    ).rejects.toThrow(/tinyasr_init failed/i);
    expect(harness.allocated.size).toBe(0);
  });

  it("should initialize optional Silero VAD and free temporary VAD buffer", async () => {
    const harness = createMockWasmHarness();
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });
    const vad = new Uint8Array([10, 20, 30, 40]).buffer;

    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer, vad });

    expect(harness.exports.tinyasr_init_vad).toHaveBeenCalledWith(42, expect.any(Number), 4);
    expect(harness.allocated.size).toBe(0);
  });

  it("should dispose engine handle and throw when Silero VAD initialization fails", async () => {
    const harness = createMockWasmHarness({
      tinyasr_init_vad: vi.fn(() => -1),
    });
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

    await expect(
      engine.init({
        wasm: new ArrayBuffer(4),
        model: new Uint8Array([1]).buffer,
        vad: new Uint8Array([2, 3]).buffer,
      }),
    ).rejects.toThrow(/VAD initialization failed/i);

    expect(harness.disposedHandles).toEqual([42]);
    expect(harness.allocated.size).toBe(0);
  });

  it("should stream audio with startStream, pushAudio, and stopStream while freeing all buffers", async () => {
    const harness = createMockWasmHarness();
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer });
    await engine.startStream();
    expect(harness.exports.tinyasr_reset).toHaveBeenCalledWith(42);

    const emptyPartial = await engine.pushAudio(new Float32Array(0));
    expect(emptyPartial).toBeNull();
    expect(harness.exports.tinyasr_feed).not.toHaveBeenCalled();

    const partial = await engine.pushAudio(new Float32Array([0.1, -0.2, 0.3]));
    expect(partial).toBe("hello");
    expect(harness.exports.tinyasr_feed).toHaveBeenCalledWith(42, expect.any(Number), 3);

    const finalResult = await engine.stopStream();
    expect(finalResult).toEqual({
      transcript: "hello world",
      segments: [{ text: "hello world", isFinal: true }],
    });
    expect(harness.allocated.size).toBe(0);
    expect(harness.freedStrings.length).toBe(2);
  });

  it("should parse JSON TranscriptionResult from transcribeBuffer and free temporary allocations", async () => {
    const harness = createMockWasmHarness();
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer });
    const result = await engine.transcribeBuffer(new Float32Array([0.5, -0.5, 0.25, -0.25]));

    expect(result).toEqual({
      transcript: "full buffer text",
      segments: [{ text: "full buffer text", startMs: 0, endMs: 1200, isFinal: true }],
    });
    expect(harness.exports.tinyasr_transcribe).toHaveBeenCalledWith(42, expect.any(Number), 4);
    expect(harness.allocated.size).toBe(0);
  });

  it("should fall back to reset -> feed -> finalize when tinyasr_transcribe is absent", async () => {
    const harness = createMockWasmHarness();
    delete harness.exports.tinyasr_transcribe;
    delete harness.exports.tinyasr_free_string;

    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });
    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer });

    const result = await engine.transcribeBuffer(new Float32Array([0.1, 0.2]));
    expect(harness.exports.tinyasr_reset).toHaveBeenCalledWith(42);
    expect(harness.exports.tinyasr_feed).toHaveBeenCalledWith(42, expect.any(Number), 2);
    expect(harness.exports.tinyasr_finalize).toHaveBeenCalledWith(42);
    expect(result).toEqual({
      transcript: "hello world",
      segments: [{ text: "hello world", isFinal: true }],
    });
    expect(harness.allocated.size).toBe(0);
  });

  it("should dispose idempotently and reject operations after dispose", async () => {
    const harness = createMockWasmHarness();
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer });
    await engine.dispose();
    await engine.dispose();

    expect(harness.disposedHandles).toEqual([42]);
    expect(() => engine.startStream()).toThrow(/not initialized/i);
    expect(() => engine.pushAudio(new Float32Array([0.1]))).toThrow(/not initialized/i);
    expect(() => engine.stopStream()).toThrow(/not initialized/i);
    expect(() => engine.transcribeBuffer(new Float32Array([0.1]))).toThrow(/not initialized/i);
  });

  it("should dispose handle and throw if vad is provided but tinyasr_init_vad is missing", async () => {
    const harness = createMockWasmHarness();
    delete harness.exports.tinyasr_init_vad;
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

    await expect(
      engine.init({
        wasm: new ArrayBuffer(4),
        model: new Uint8Array([1]).buffer,
        vad: new Uint8Array([2]).buffer,
      }),
    ).rejects.toThrow(/does not export tinyasr_init_vad/i);
    expect(harness.disposedHandles).toEqual([42]);
  });

  it("should throw on allocation failure, non-zero reset/feed status, and free PCM on transcribe error", async () => {
    const allocFailHarness = createMockWasmHarness({
      alloc: vi.fn(() => 0),
    });
    const allocFailEngine = createWasmTinyAsrEngine({ instantiate: allocFailHarness.instantiate });
    await expect(
      allocFailEngine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1, 2]).buffer }),
    ).rejects.toThrow(/allocation failed/i);

    const statusHarness = createMockWasmHarness({
      tinyasr_reset: vi.fn(() => -2),
      tinyasr_feed: vi.fn(() => -3),
      tinyasr_transcribe: vi.fn(() => {
        throw new Error("boom");
      }),
    });
    const statusEngine = createWasmTinyAsrEngine({ instantiate: statusHarness.instantiate });
    await statusEngine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer });

    expect(() => statusEngine.startStream()).toThrow(/tinyasr_reset failed/i);
    expect(() => statusEngine.pushAudio(new Float32Array([0.1]))).toThrow(/tinyasr_feed failed/i);
    expect(() => statusEngine.transcribeBuffer(new Float32Array([0.1]))).toThrow(/boom/);
    expect(statusHarness.allocated.size).toBe(0);
  });

  it("should handle absent tinyasr_get_partial, empty finalize result, and invalid JSON text", async () => {
    const harness = createMockWasmHarness();
    delete harness.exports.tinyasr_get_partial;
    harness.exports.tinyasr_finalize = vi
      .fn()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(harness.writeCString("{not valid json"));

    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });
    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer });

    expect(await engine.pushAudio(new Float32Array([0.2]))).toBeNull();
    expect(await engine.stopStream()).toEqual({ transcript: "", segments: [] });
    expect(await engine.stopStream()).toEqual({
      transcript: "{not valid json",
      segments: [{ text: "{not valid json", isFinal: true }],
    });
    expect(harness.allocated.size).toBe(0);
  });

  it("should dispose engine handle exactly once when tinyasr_init_vad throws or fails on 0-length VAD", async () => {
    const throwingHarness = createMockWasmHarness({
      tinyasr_init_vad: vi.fn(() => {
        throw new Error("wasm trap");
      }),
    });
    const throwingEngine = createWasmTinyAsrEngine({ instantiate: throwingHarness.instantiate });

    await expect(
      throwingEngine.init({
        wasm: new ArrayBuffer(4),
        model: new Uint8Array([1]).buffer,
        vad: new Uint8Array([2, 3]).buffer,
      }),
    ).rejects.toThrow(/wasm trap/);
    expect(throwingHarness.disposedHandles).toEqual([42]);
    expect(throwingHarness.allocated.size).toBe(0);

    const zeroLenHarness = createMockWasmHarness({
      tinyasr_init_vad: vi.fn(() => -1),
    });
    const zeroLenEngine = createWasmTinyAsrEngine({ instantiate: zeroLenHarness.instantiate });

    await expect(
      zeroLenEngine.init({
        wasm: new ArrayBuffer(4),
        model: new Uint8Array([1]).buffer,
        vad: new ArrayBuffer(0),
      }),
    ).rejects.toThrow(/VAD initialization failed/i);
    expect(zeroLenHarness.disposedHandles).toEqual([42]);
  });

  it("should reject invalid negative or out-of-bounds string pointers and short-circuit 0-length transcribeBuffer", async () => {
    const harness = createMockWasmHarness({
      tinyasr_finalize: vi.fn(() => -1),
    });
    const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });
    await engine.init({ wasm: new ArrayBuffer(4), model: new Uint8Array([1]).buffer });

    expect(() => engine.stopStream()).toThrow(/invalid string pointer: -1/i);
    expect(harness.freedStrings).toHaveLength(0);

    const emptyResult = await engine.transcribeBuffer(new Float32Array(0));
    expect(emptyResult).toEqual({ transcript: "", segments: [] });
    expect(harness.exports.tinyasr_transcribe).not.toHaveBeenCalled();
  });
});
