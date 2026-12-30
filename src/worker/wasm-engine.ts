import type { TranscriptionResult, TranscriptSegment } from "../core/types.js";

export interface TinyAsrEngineInitParams {
  wasm: ArrayBuffer;
  model: ArrayBuffer;
  vad?: ArrayBuffer;
  language?: string;
}

export interface TinyAsrEngine {
  init(params: TinyAsrEngineInitParams): Promise<void>;
  startStream(): Promise<void> | void;
  pushAudio(chunk: Float32Array): Promise<string | null> | string | null;
  stopStream(): Promise<TranscriptionResult> | TranscriptionResult;
  transcribeBuffer(pcm16k: Float32Array): Promise<TranscriptionResult> | TranscriptionResult;
  dispose(): Promise<void> | void;
}

export interface TinyAsrWasmExports {
  memory: WebAssembly.Memory;
  alloc?: (byteLength: number) => number;
  malloc?: (byteLength: number) => number;
  free: (ptr: number) => void;
  tinyasr_init: (modelPtr: number, modelLen: number, langPtr: number, langLen: number) => number;
  tinyasr_init_vad?: (handle: number, vadPtr: number, vadLen: number) => number;
  tinyasr_reset: (handle: number) => number;
  tinyasr_feed: (handle: number, pcmPtr: number, sampleCount: number) => number;
  tinyasr_get_partial?: (handle: number) => number;
  tinyasr_finalize: (handle: number) => number;
  tinyasr_transcribe?: (handle: number, pcmPtr: number, sampleCount: number) => number;
  tinyasr_free_string?: (ptr: number) => void;
  tinyasr_dispose: (handle: number) => void;
}

export interface WasmTinyAsrEngineOptions {
  instantiate?: (
    wasm: ArrayBuffer,
    imports: WebAssembly.Imports,
  ) => Promise<WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance>;
  imports?: WebAssembly.Imports;
}

interface ResolvedWasmExports extends TinyAsrWasmExports {
  allocFn: (byteLength: number) => number;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8");

const REQUIRED_FN_EXPORTS = [
  "free",
  "tinyasr_init",
  "tinyasr_reset",
  "tinyasr_feed",
  "tinyasr_finalize",
  "tinyasr_dispose",
] as const;

function isInstantiatedSource(
  value: WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance,
): value is WebAssembly.WebAssemblyInstantiatedSource {
  return "instance" in value;
}

function validateWasmExports(rawExports: WebAssembly.Exports): ResolvedWasmExports {
  const exportsRecord = rawExports as Record<string, unknown>;
  const missing: string[] = [];

  if (!(exportsRecord.memory instanceof WebAssembly.Memory)) {
    missing.push("memory");
  }

  const allocCandidate =
    typeof exportsRecord.alloc === "function"
      ? exportsRecord.alloc
      : typeof exportsRecord.malloc === "function"
        ? exportsRecord.malloc
        : undefined;

  if (!allocCandidate) {
    missing.push("alloc (or malloc)");
  }

  for (const name of REQUIRED_FN_EXPORTS) {
    if (typeof exportsRecord[name] !== "function") {
      missing.push(name);
    }
  }

  if (missing.length > 0) {
    throw new Error(`TinyASR WASM module is missing required exports: ${missing.join(", ")}.`);
  }

  return {
    ...(rawExports as unknown as TinyAsrWasmExports),
    allocFn: allocCandidate as (byteLength: number) => number,
  };
}

function allocateAndCopyBytes(exports: ResolvedWasmExports, bytes: Uint8Array): number {
  if (bytes.byteLength === 0) {
    return 0;
  }
  const ptr = exports.allocFn(bytes.byteLength);
  if (ptr <= 0) {
    throw new Error(`TinyASR WASM allocation failed for ${bytes.byteLength} bytes.`);
  }
  try {
    new Uint8Array(exports.memory.buffer, ptr, bytes.byteLength).set(bytes);
  } catch (error) {
    exports.free(ptr);
    throw error;
  }
  return ptr;
}

function readCStringAndFree(exports: ResolvedWasmExports, ptr: number): string {
  if (ptr === 0) {
    return "";
  }
  const view = new Uint8Array(exports.memory.buffer);
  if (ptr < 0 || ptr >= view.byteLength) {
    throw new Error(`TinyASR WASM returned an invalid string pointer: ${ptr}.`);
  }
  try {
    let end = ptr;
    while (end < view.byteLength && view[end] !== 0) {
      end += 1;
    }
    return TEXT_DECODER.decode(view.subarray(ptr, end));
  } finally {
    const freeStr = exports.tinyasr_free_string ?? exports.free;
    freeStr(ptr);
  }
}

function isTranscriptSegment(value: unknown): value is TranscriptSegment {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.text === "string" && typeof record.isFinal === "boolean";
}

function normalizeTranscriptionResult(rawText: string): TranscriptionResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { transcript: "", segments: [] };
  }

  if (trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "object" && parsed !== null) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.transcript === "string") {
          const transcript = record.transcript.trim();
          const segments = Array.isArray(record.segments)
            ? record.segments.filter(isTranscriptSegment)
            : transcript
              ? [{ text: transcript, isFinal: true }]
              : [];
          return { transcript, segments };
        }
      }
    } catch {
      // Fall back to plain-text normalization when payload is not valid JSON.
    }
  }

  return {
    transcript: trimmed,
    segments: [{ text: trimmed, isFinal: true }],
  };
}

export function createWasmTinyAsrEngine(options: WasmTinyAsrEngineOptions = {}): TinyAsrEngine {
  let exports: ResolvedWasmExports | null = null;
  let handle = 0;

  const ensureInitialized = (): { exports: ResolvedWasmExports; handle: number } => {
    if (!exports || handle <= 0) {
      throw new Error("TinyASR WASM engine is not initialized.");
    }
    return { exports, handle };
  };

  const disposeInternal = (): void => {
    if (exports && handle > 0) {
      exports.tinyasr_dispose(handle);
    }
    handle = 0;
    exports = null;
  };

  const feedChunk = (
    activeExports: ResolvedWasmExports,
    activeHandle: number,
    chunk: Float32Array,
  ): void => {
    if (chunk.length === 0) {
      return;
    }
    const pcmBytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const pcmPtr = allocateAndCopyBytes(activeExports, pcmBytes);
    try {
      const status = activeExports.tinyasr_feed(activeHandle, pcmPtr, chunk.length);
      if (status !== 0) {
        throw new Error(`TinyASR tinyasr_feed failed with status ${status}.`);
      }
    } finally {
      if (pcmPtr > 0) {
        activeExports.free(pcmPtr);
      }
    }
  };

  return {
    async init(params: TinyAsrEngineInitParams): Promise<void> {
      disposeInternal();

      const instantiate =
        options.instantiate ??
        ((wasm: ArrayBuffer, imports: WebAssembly.Imports) =>
          WebAssembly.instantiate(wasm, imports));

      const instantiated = await instantiate(params.wasm, options.imports ?? {});
      const instance = isInstantiatedSource(instantiated) ? instantiated.instance : instantiated;
      const validated = validateWasmExports(instance.exports);

      const modelBytes = new Uint8Array(params.model);
      const langBytes = params.language ? TEXT_ENCODER.encode(params.language) : new Uint8Array(0);

      let modelPtr = 0;
      let langPtr = 0;
      let createdHandle = 0;

      try {
        modelPtr = allocateAndCopyBytes(validated, modelBytes);
        langPtr = allocateAndCopyBytes(validated, langBytes);
        createdHandle = validated.tinyasr_init(
          modelPtr,
          modelBytes.byteLength,
          langPtr,
          langBytes.byteLength,
        );
        if (createdHandle <= 0) {
          throw new Error(`TinyASR tinyasr_init failed with handle ${createdHandle}.`);
        }
      } finally {
        if (langPtr > 0) {
          validated.free(langPtr);
        }
        if (modelPtr > 0) {
          validated.free(modelPtr);
        }
      }

      if (params.vad) {
        if (typeof validated.tinyasr_init_vad !== "function") {
          validated.tinyasr_dispose(createdHandle);
          throw new Error("TinyASR WASM module does not export tinyasr_init_vad.");
        }

        const vadBytes = new Uint8Array(params.vad);
        let vadPtr = 0;
        try {
          vadPtr = allocateAndCopyBytes(validated, vadBytes);
          const vadStatus = validated.tinyasr_init_vad(createdHandle, vadPtr, vadBytes.byteLength);
          if (vadStatus !== 0) {
            throw new Error(`TinyASR Silero VAD initialization failed with status ${vadStatus}.`);
          }
        } catch (error) {
          validated.tinyasr_dispose(createdHandle);
          throw error;
        } finally {
          if (vadPtr > 0) {
            validated.free(vadPtr);
          }
        }
      }

      exports = validated;
      handle = createdHandle;
    },

    startStream(): void {
      const { exports: activeExports, handle: activeHandle } = ensureInitialized();
      const status = activeExports.tinyasr_reset(activeHandle);
      if (status !== 0) {
        throw new Error(`TinyASR tinyasr_reset failed with status ${status}.`);
      }
    },

    pushAudio(chunk: Float32Array): string | null {
      const { exports: activeExports, handle: activeHandle } = ensureInitialized();
      if (chunk.length === 0) {
        return null;
      }
      feedChunk(activeExports, activeHandle, chunk);
      if (typeof activeExports.tinyasr_get_partial !== "function") {
        return null;
      }
      const ptr = activeExports.tinyasr_get_partial(activeHandle);
      const text = readCStringAndFree(activeExports, ptr).trim();
      return text.length > 0 ? text : null;
    },

    stopStream(): TranscriptionResult {
      const { exports: activeExports, handle: activeHandle } = ensureInitialized();
      const ptr = activeExports.tinyasr_finalize(activeHandle);
      const rawText = readCStringAndFree(activeExports, ptr);
      return normalizeTranscriptionResult(rawText);
    },

    transcribeBuffer(pcm16k: Float32Array): TranscriptionResult {
      const { exports: activeExports, handle: activeHandle } = ensureInitialized();
      if (pcm16k.length === 0) {
        return { transcript: "", segments: [] };
      }

      if (typeof activeExports.tinyasr_transcribe === "function") {
        const pcmBytes = new Uint8Array(pcm16k.buffer, pcm16k.byteOffset, pcm16k.byteLength);
        const pcmPtr = allocateAndCopyBytes(activeExports, pcmBytes);
        try {
          const ptr = activeExports.tinyasr_transcribe(activeHandle, pcmPtr, pcm16k.length);
          const rawText = readCStringAndFree(activeExports, ptr);
          return normalizeTranscriptionResult(rawText);
        } finally {
          if (pcmPtr > 0) {
            activeExports.free(pcmPtr);
          }
        }
      }

      const resetStatus = activeExports.tinyasr_reset(activeHandle);
      if (resetStatus !== 0) {
        throw new Error(`TinyASR tinyasr_reset failed with status ${resetStatus}.`);
      }
      feedChunk(activeExports, activeHandle, pcm16k);
      const ptr = activeExports.tinyasr_finalize(activeHandle);
      const rawText = readCStringAndFree(activeExports, ptr);
      return normalizeTranscriptionResult(rawText);
    },

    dispose(): void {
      disposeInternal();
    },
  };
}
