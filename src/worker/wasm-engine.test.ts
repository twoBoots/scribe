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

  describe("official dkaraush/tinyasr WASM ABI", () => {
    function createOfficialTinyAsrHarness(overrides: Record<string, unknown> = {}) {
      const memory = new WebAssembly.Memory({ initial: 2 });
      const allocated = new Map<number, number>();
      let nextPtr = 256;
      let receivedImports: WebAssembly.Imports | undefined;

      const writeCString = (text: string, targetPtr?: number): number => {
        const bytes = new TextEncoder().encode(`${text}\0`);
        const ptr = targetPtr ?? nextPtr;
        if (targetPtr === undefined) {
          nextPtr += bytes.byteLength + 16;
        }
        new Uint8Array(memory.buffer, ptr, bytes.byteLength).set(bytes);
        return ptr;
      };

      const tinyasr_alloc = vi.fn((n: number) => {
        const ptr = nextPtr;
        nextPtr += Math.max(n, 8);
        allocated.set(ptr, n);
        return ptr;
      });
      const tinyasr_dealloc = vi.fn((ptr: number) => {
        allocated.delete(ptr);
      });

      let pushCount = 0;
      let fileNextCalls = 0;
      const freedSessions: number[] = [];
      const freedFiles: number[] = [];

      const rawExports: Record<string, unknown> = {
        memory,
        tinyasr_alloc,
        tinyasr_dealloc,
        tinyasr_clock: vi.fn(() => 7),
        tinyasr_load: vi.fn(
          (_mPtr: number, mLen: number, _vPtr: number, vLen: number, errPtr: number) => {
            if (mLen === 0 || vLen === 0) {
              writeCString("missing model or vad", errPtr);
              return 0;
            }
            return 101;
          },
        ),
        tinyasr_session_new: vi.fn(() => 202),
        tinyasr_session_push: vi.fn(() => {
          pushCount += 1;
          if (pushCount === 1) {
            return writeCString(
              JSON.stringify([
                {
                  type: "partial",
                  open: [{ text: "hello", start: 0.1 }],
                  tail: [{ text: "wor", start: 0.4 }],
                },
              ]),
            );
          }
          return writeCString(
            JSON.stringify([
              {
                type: "commit",
                words: [
                  { text: "hello", start: 0.1, end: 0.35 },
                  { text: "world", start: 0.4, end: 0.8 },
                ],
              },
            ]),
          );
        }),
        tinyasr_session_finish: vi.fn(() =>
          writeCString(
            JSON.stringify([
              {
                type: "commit",
                words: [{ text: "!", start: 0.85, end: 0.9, join: true }],
              },
            ]),
          ),
        ),
        tinyasr_session_free: vi.fn((s: number) => {
          freedSessions.push(s);
        }),
        tinyasr_file_new: vi.fn(() => 303),
        tinyasr_file_push: vi.fn(),
        tinyasr_file_next: vi.fn(() => {
          fileNextCalls += 1;
          if (fileNextCalls === 1) {
            return writeCString(
              JSON.stringify([
                { text: "file", start: 0.0, end: 0.2 },
                { text: "done", start: 0.25, end: 0.6 },
              ]),
            );
          }
          return 0;
        }),
        tinyasr_file_finish: vi.fn(),
        tinyasr_file_free: vi.fn((f: number) => {
          freedFiles.push(f);
        }),
        ...overrides,
      };

      const instantiate = vi.fn(async (_wasm: ArrayBuffer, imports: WebAssembly.Imports) => {
        receivedImports = imports;
        return { exports: rawExports } as unknown as WebAssembly.Instance;
      });

      return {
        instantiate,
        allocated,
        freedSessions,
        freedFiles,
        getReceivedImports: () => receivedImports,
        exports: rawExports,
      };
    }

    it("should instantiate with env.now, load model+VAD, stream JSON events, and transcribe files", async () => {
      const harness = createOfficialTinyAsrHarness();
      const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

      await engine.init({
        wasm: new ArrayBuffer(8),
        model: new Uint8Array([1, 2, 3]).buffer,
        vad: new Uint8Array([4, 5, 6]).buffer,
        language: "en",
      });

      const envImports = harness.getReceivedImports()?.env as Record<string, unknown> | undefined;
      const nowFn = envImports?.now as (() => number) | undefined;
      expect(typeof nowFn).toBe("function");
      expect(typeof nowFn?.()).toBe("number");

      await engine.startStream();
      expect(await engine.pushAudio(new Float32Array([0.1, 0.2]))).toBe("hello wor");
      expect(await engine.pushAudio(new Float32Array([0.3, 0.4]))).toBe("hello world");

      const streamResult = await engine.stopStream();
      expect(streamResult).toEqual({
        transcript: "hello world!",
        segments: [
          { text: "hello", startMs: 100, endMs: 350, isFinal: true },
          { text: "world", startMs: 400, endMs: 800, isFinal: true },
          { text: "!", startMs: 850, endMs: 900, isFinal: true },
        ],
      });
      expect(harness.freedSessions).toEqual([202]);

      const fileResult = await engine.transcribeBuffer(new Float32Array([0.1, 0.2, 0.3]));
      expect(fileResult).toEqual({
        transcript: "file done",
        segments: [
          { text: "file", startMs: 0, endMs: 200, isFinal: true },
          { text: "done", startMs: 250, endMs: 600, isFinal: true },
        ],
      });
      expect(harness.freedFiles).toEqual([303]);

      await engine.dispose();
      expect(harness.allocated.size).toBe(0);
    });

    it("should surface the C error message when tinyasr_load returns 0", async () => {
      const harness = createOfficialTinyAsrHarness();
      const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });

      await expect(
        engine.init({
          wasm: new ArrayBuffer(8),
          model: new Uint8Array([1, 2, 3]).buffer,
        }),
      ).rejects.toThrow(/missing model or vad/i);
      expect(harness.allocated.size).toBe(0);
    });

    it("should free model allocation if VAD allocation fails and dispose active sessions + models cleanly", async () => {
      let allocCalls = 0;
      const failVadHarness = createOfficialTinyAsrHarness({
        tinyasr_alloc: vi.fn((_n: number) => {
          allocCalls += 1;
          if (allocCalls === 2) {
            return 0;
          }
          return 256 + allocCalls * 64;
        }),
      });
      const failEngine = createWasmTinyAsrEngine({ instantiate: failVadHarness.instantiate });
      await expect(
        failEngine.init({
          wasm: new ArrayBuffer(8),
          model: new Uint8Array([1, 2, 3]).buffer,
          vad: new Uint8Array([4, 5, 6]).buffer,
        }),
      ).rejects.toThrow(/allocation failed/i);
      expect(failVadHarness.exports.tinyasr_dealloc).toHaveBeenCalledTimes(1);

      const tinyasr_free = vi.fn();
      const harness = createOfficialTinyAsrHarness({
        tinyasr_free,
      });
      const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });
      await engine.init({
        wasm: new ArrayBuffer(8),
        model: new Uint8Array([1, 2, 3]).buffer,
        vad: new Uint8Array([4, 5, 6]).buffer,
      });
      await engine.startStream();
      await engine.dispose();

      expect(harness.freedSessions).toEqual([202]);
      expect(tinyasr_free).toHaveBeenCalledWith(101);
    });

    it("should emit typed partial, commit (vad), and replace (model) events via onEvent", async () => {
      const receivedEvents: Array<{ kind: string; source: string; text: string }> = [];
      let pushCall = 0;
      const harness = createOfficialTinyAsrHarness({
        tinyasr_session_push: vi.fn(() => {
          pushCall += 1;
          const payload =
            pushCall === 1
              ? [
                  {
                    type: "partial",
                    open: [{ text: "hello", start: 0.1 }],
                    tail: [{ text: "wor" }],
                  },
                ]
              : pushCall === 2
                ? [
                    {
                      type: "commit",
                      words: [
                        { text: "hello", start: 0.1, end: 0.3 },
                        { text: "world.", start: 0.35, end: 0.7 },
                      ],
                    },
                  ]
                : [
                    {
                      type: "replace",
                      words: [
                        { text: "Hello,", start: 0.1, end: 0.3 },
                        { text: "world!", start: 0.35, end: 0.7 },
                      ],
                    },
                  ];
          const bytes = new TextEncoder().encode(`${JSON.stringify(payload)}\0`);
          const ptr = 1024 + pushCall * 256;
          new Uint8Array(
            (harness.exports.memory as WebAssembly.Memory).buffer,
            ptr,
            bytes.byteLength,
          ).set(bytes);
          return ptr;
        }),
      });

      const engine = createWasmTinyAsrEngine({
        instantiate: harness.instantiate,
        onEvent: (ev) => receivedEvents.push({ kind: ev.kind, source: ev.source, text: ev.text }),
      });

      await engine.init({
        wasm: new ArrayBuffer(8),
        model: new Uint8Array([1, 2]).buffer,
        vad: new Uint8Array([3, 4]).buffer,
      });
      await engine.startStream();
      await engine.pushAudio(new Float32Array([0.1]));
      await engine.pushAudio(new Float32Array([0.2]));
      await engine.pushAudio(new Float32Array([0.3]));

      expect(receivedEvents).toEqual([
        { kind: "partial", source: "model", text: "hello wor" },
        { kind: "commit", source: "vad", text: "hello world." },
        { kind: "replace", source: "model", text: "Hello, world!" },
      ]);
      await engine.dispose();
    });

    it("should apply and clear context via tinyasr_session_set_context and tinyasr_file_set_context and free all temp buffers", async () => {
      const readMemCString = (memory: WebAssembly.Memory, ptr: number): string | null => {
        if (ptr === 0) {
          return null;
        }
        const view = new Uint8Array(memory.buffer);
        let end = ptr;
        while (end < view.byteLength && view[end] !== 0) {
          end += 1;
        }
        return new TextDecoder("utf-8").decode(view.subarray(ptr, end));
      };

      const sessionContextCalls: Array<{
        sessionPtr: number;
        title: string | null;
        description: string | null;
        caption: string | null;
        score: number;
      }> = [];
      const fileContextCalls: Array<{
        filePtr: number;
        title: string | null;
        description: string | null;
        caption: string | null;
        score: number;
      }> = [];

      const harness = createOfficialTinyAsrHarness();
      const memory = harness.exports.memory as WebAssembly.Memory;
      harness.exports.tinyasr_session_set_context = vi.fn(
        (
          sessionPtr: number,
          titlePtr: number,
          descPtr: number,
          captionPtr: number,
          score: number,
        ) => {
          sessionContextCalls.push({
            sessionPtr,
            title: readMemCString(memory, titlePtr),
            description: readMemCString(memory, descPtr),
            caption: readMemCString(memory, captionPtr),
            score,
          });
        },
      );
      harness.exports.tinyasr_file_set_context = vi.fn(
        (
          filePtr: number,
          titlePtr: number,
          descPtr: number,
          captionPtr: number,
          score: number,
        ) => {
          fileContextCalls.push({
            filePtr,
            title: readMemCString(memory, titlePtr),
            description: readMemCString(memory, descPtr),
            caption: readMemCString(memory, captionPtr),
            score,
          });
        },
      );

      const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });
      await engine.init({
        wasm: new ArrayBuffer(8),
        model: new Uint8Array([1, 2]).buffer,
        vad: new Uint8Array([3, 4]).buffer,
      });

      // Start stream with context (empty caption should become 0 ptr, omitted score -> 0)
      await engine.startStream({
        title: "twoBoots Scribe",
        description: "TinyASR WebAssembly",
        caption: "",
      });
      expect(sessionContextCalls).toEqual([
        {
          sessionPtr: 202,
          title: "twoBoots Scribe",
          description: "TinyASR WebAssembly",
          caption: null,
          score: 0,
        },
      ]);
      expect(harness.allocated.size).toBe(0);

      // Live update with explicit score and caption
      await engine.setContext?.({
        title: "Cooper SDD",
        caption: "Spec-driven development",
        score: 2.25,
      });
      expect(sessionContextCalls[1]).toEqual({
        sessionPtr: 202,
        title: "Cooper SDD",
        description: null,
        caption: "Spec-driven development",
        score: 2.25,
      });
      expect(harness.allocated.size).toBe(0);

      // Clear with null -> (sessionPtr, 0, 0, 0, 0)
      await engine.setContext?.(null);
      expect(sessionContextCalls[2]).toEqual({
        sessionPtr: 202,
        title: null,
        description: null,
        caption: null,
        score: 0,
      });
      expect(harness.allocated.size).toBe(0);

      await engine.stopStream();

      // File transcription with context invokes tinyasr_file_set_context before pushing PCM
      await engine.transcribeBuffer(new Float32Array([0.1, 0.2]), {
        title: "Troop",
        description: "Git worktree",
        score: 1.8,
      });
      expect(fileContextCalls).toEqual([
        {
          filePtr: 303,
          title: "Troop",
          description: "Git worktree",
          caption: null,
          score: 1.8,
        },
      ]);
      expect(harness.allocated.size).toBe(0);

      await engine.dispose();
    });

    it("should no-op context calls when optional set_context exports are absent", async () => {
      const harness = createOfficialTinyAsrHarness();
      const engine = createWasmTinyAsrEngine({ instantiate: harness.instantiate });
      await engine.init({
        wasm: new ArrayBuffer(8),
        model: new Uint8Array([1, 2]).buffer,
        vad: new Uint8Array([3, 4]).buffer,
      });

      await engine.startStream({ title: "twoBoots" });
      await expect(Promise.resolve(engine.setContext?.({ title: "Cooper" }))).resolves.toBeUndefined();
      await engine.stopStream();
      expect(
        await engine.transcribeBuffer(new Float32Array([0.1]), { title: "Troop" }),
      ).toMatchObject({ transcript: "file done" });
      expect(harness.allocated.size).toBe(0);
      await engine.dispose();
    });
  });
});
