import type {
  ScribeContext,
  ScribeTranscriptEventPayload,
  TranscriptionResult,
  TranscriptSegment,
} from "../core/types.js";

export interface TinyAsrEngineInitParams {
  wasm: ArrayBuffer;
  model: ArrayBuffer;
  vad?: ArrayBuffer;
  language?: string;
}

export interface TinyAsrEngine {
  init(params: TinyAsrEngineInitParams): Promise<void>;
  startStream(context?: ScribeContext | null): Promise<void> | void;
  setContext?(context: ScribeContext | null): Promise<void> | void;
  pushAudio(chunk: Float32Array): Promise<string | null> | string | null;
  stopStream(): Promise<TranscriptionResult> | TranscriptionResult;
  transcribeBuffer(
    pcm16k: Float32Array,
    context?: ScribeContext | null,
  ): Promise<TranscriptionResult> | TranscriptionResult;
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

export interface OfficialTinyAsrWasmExports {
  memory: WebAssembly.Memory;
  tinyasr_alloc: (byteLength: number) => number;
  tinyasr_dealloc: (ptr: number, byteLength: number) => void;
  tinyasr_clock: () => number;
  tinyasr_load: (
    modelPtr: number,
    modelLen: number,
    vadPtr: number,
    vadLen: number,
    errPtr: number,
    errLen: number,
  ) => number;
  tinyasr_free?: (modelsPtr: number) => void;
  tinyasr_session_new: (
    modelsPtr: number,
    langPtr: number,
    clockPtr: number,
    beam: number,
    flags: number,
    errPtr: number,
    errLen: number,
  ) => number;
  tinyasr_session_push: (sessionPtr: number, pcmPtr: number, sampleCount: number) => number;
  tinyasr_session_finish: (sessionPtr: number) => number;
  tinyasr_session_free: (sessionPtr: number) => void;
  tinyasr_session_set_context?: (
    sessionPtr: number,
    titlePtr: number,
    descPtr: number,
    captionPtr: number,
    score: number,
  ) => void;
  tinyasr_file_new: (
    modelsPtr: number,
    langPtr: number,
    beam: number,
    errPtr: number,
    errLen: number,
  ) => number;
  tinyasr_file_push: (filePtr: number, pcmPtr: number, sampleCount: number) => void;
  tinyasr_file_next: (filePtr: number) => number;
  tinyasr_file_finish: (filePtr: number) => void;
  tinyasr_file_free: (filePtr: number) => void;
  tinyasr_file_set_context?: (
    filePtr: number,
    titlePtr: number,
    descPtr: number,
    captionPtr: number,
    score: number,
  ) => void;
}

export interface WasmTinyAsrEngineOptions {
  instantiate?: (
    wasm: ArrayBuffer,
    imports: WebAssembly.Imports,
  ) => Promise<WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance>;
  imports?: WebAssembly.Imports;
  onEvent?: (event: ScribeTranscriptEventPayload) => void;
}

interface ResolvedSimpleWasmExports extends TinyAsrWasmExports {
  allocFn: (byteLength: number) => number;
}

interface OfficialTinyAsrWord {
  text: string;
  start?: number;
  end?: number;
  join?: boolean;
}

interface OfficialTinyAsrEvent {
  type: "commit" | "replace" | "partial";
  words?: OfficialTinyAsrWord[];
  open?: OfficialTinyAsrWord[];
  tail?: OfficialTinyAsrWord[];
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8");
const DEFAULT_BEAM_WIDTH = 1;
const FILE_CHUNK_SAMPLES = 80_000;

const REQUIRED_SIMPLE_FN_EXPORTS = [
  "free",
  "tinyasr_init",
  "tinyasr_reset",
  "tinyasr_feed",
  "tinyasr_finalize",
  "tinyasr_dispose",
] as const;

const REQUIRED_OFFICIAL_FN_EXPORTS = [
  "tinyasr_alloc",
  "tinyasr_dealloc",
  "tinyasr_clock",
  "tinyasr_load",
  "tinyasr_session_new",
  "tinyasr_session_push",
  "tinyasr_session_finish",
  "tinyasr_session_free",
  "tinyasr_file_new",
  "tinyasr_file_push",
  "tinyasr_file_next",
  "tinyasr_file_finish",
  "tinyasr_file_free",
] as const;

function isInstantiatedSource(
  value: WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance,
): value is WebAssembly.WebAssemblyInstantiatedSource {
  return "instance" in value;
}

function buildDefaultImports(userImports?: WebAssembly.Imports): WebAssembly.Imports {
  const userEnv =
    userImports && typeof userImports.env === "object" && userImports.env !== null
      ? (userImports.env as Record<string, WebAssembly.ImportValue>)
      : {};

  return {
    ...userImports,
    env: {
      now: () => performance.now() / 1000,
      ...userEnv,
    },
  };
}

function isOfficialTinyAsrModule(rawExports: WebAssembly.Exports): boolean {
  const record = rawExports as Record<string, unknown>;
  return typeof record.tinyasr_load === "function" && typeof record.tinyasr_alloc === "function";
}

function validateOfficialExports(rawExports: WebAssembly.Exports): OfficialTinyAsrWasmExports {
  const exportsRecord = rawExports as Record<string, unknown>;
  const missing: string[] = [];

  if (!(exportsRecord.memory instanceof WebAssembly.Memory)) {
    missing.push("memory");
  }
  for (const name of REQUIRED_OFFICIAL_FN_EXPORTS) {
    if (typeof exportsRecord[name] !== "function") {
      missing.push(name);
    }
  }
  if (missing.length > 0) {
    throw new Error(`TinyASR WASM module is missing required exports: ${missing.join(", ")}.`);
  }

  return rawExports as unknown as OfficialTinyAsrWasmExports;
}

function validateSimpleExports(rawExports: WebAssembly.Exports): ResolvedSimpleWasmExports {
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

  for (const name of REQUIRED_SIMPLE_FN_EXPORTS) {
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

function readCString(memory: WebAssembly.Memory, ptr: number): string {
  if (ptr === 0) {
    return "";
  }
  const view = new Uint8Array(memory.buffer);
  if (ptr < 0 || ptr >= view.byteLength) {
    throw new Error(`TinyASR WASM returned an invalid string pointer: ${ptr}.`);
  }
  let end = ptr;
  while (end < view.byteLength && view[end] !== 0) {
    end += 1;
  }
  return TEXT_DECODER.decode(view.subarray(ptr, end));
}

function allocateAndCopyBytes(exports: ResolvedSimpleWasmExports, bytes: Uint8Array): number {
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

function readCStringAndFree(exports: ResolvedSimpleWasmExports, ptr: number): string {
  if (ptr === 0) {
    return "";
  }
  const view = new Uint8Array(exports.memory.buffer);
  if (ptr < 0 || ptr >= view.byteLength) {
    throw new Error(`TinyASR WASM returned an invalid string pointer: ${ptr}.`);
  }
  try {
    return readCString(exports.memory, ptr);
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

function formatOfficialWords(words: readonly OfficialTinyAsrWord[]): string {
  let out = "";
  for (const word of words) {
    if (!word.text) {
      continue;
    }
    if (word.text === "\n" || word.text === "\n\n") {
      out += word.text;
      continue;
    }
    if (out.length > 0 && !out.endsWith("\n") && !word.join) {
      out += " ";
    }
    out += word.text;
  }
  return out.trim();
}

function wordsToSegments(words: readonly OfficialTinyAsrWord[]): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  for (const word of words) {
    if (!word.text || word.text === "\n" || word.text === "\n\n") {
      continue;
    }
    const segment: TranscriptSegment = {
      text: word.text,
      isFinal: true,
    };
    if (typeof word.start === "number" && Number.isFinite(word.start)) {
      segment.startMs = Math.round(word.start * 1000);
    }
    if (typeof word.end === "number" && Number.isFinite(word.end)) {
      segment.endMs = Math.round(word.end * 1000);
    }
    segments.push(segment);
  }
  return segments;
}

function parseOfficialJsonArray<T>(raw: string): T[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function createWasmTinyAsrEngine(options: WasmTinyAsrEngineOptions = {}): TinyAsrEngine {
  let simpleExports: ResolvedSimpleWasmExports | null = null;
  let simpleHandle = 0;

  let officialExports: OfficialTinyAsrWasmExports | null = null;
  let officialModelsPtr = 0;
  let officialSessionPtr = 0;
  let officialLanguage = "";
  let committedWords: OfficialTinyAsrWord[] = [];
  let openWords: OfficialTinyAsrWord[] = [];
  let tailWords: OfficialTinyAsrWord[] = [];
  let lastEmittedPartial = "";

  const putOfficialBytes = (
    ex: OfficialTinyAsrWasmExports,
    bytes: Uint8Array,
  ): [number, number] => {
    if (bytes.byteLength === 0) {
      return [0, 0];
    }
    const ptr = ex.tinyasr_alloc(bytes.byteLength);
    if (ptr <= 0) {
      throw new Error(`TinyASR WASM allocation failed for ${bytes.byteLength} bytes.`);
    }
    try {
      new Uint8Array(ex.memory.buffer, ptr, bytes.byteLength).set(bytes);
    } catch (error) {
      ex.tinyasr_dealloc(ptr, bytes.byteLength);
      throw error;
    }
    return [ptr, bytes.byteLength];
  };

  const freeOfficialBytes = (ex: OfficialTinyAsrWasmExports, alloc: [number, number]): void => {
    if (alloc[0] > 0 && alloc[1] > 0) {
      ex.tinyasr_dealloc(alloc[0], alloc[1]);
    }
  };

  const applyOfficialContext = (
    ex: OfficialTinyAsrWasmExports,
    applyFn:
      | ((
          targetPtr: number,
          titlePtr: number,
          descPtr: number,
          captionPtr: number,
          score: number,
        ) => void)
      | undefined,
    targetPtr: number,
    context: ScribeContext | null,
  ): void => {
    if (typeof applyFn !== "function" || targetPtr <= 0) {
      return;
    }
    if (context === null) {
      applyFn(targetPtr, 0, 0, 0, 0);
      return;
    }

    let titleAlloc: [number, number] = [0, 0];
    let descAlloc: [number, number] = [0, 0];
    let captionAlloc: [number, number] = [0, 0];

    try {
      if (context.title) {
        titleAlloc = putOfficialBytes(ex, TEXT_ENCODER.encode(`${context.title}\0`));
      }
      if (context.description) {
        descAlloc = putOfficialBytes(ex, TEXT_ENCODER.encode(`${context.description}\0`));
      }
      if (context.caption) {
        captionAlloc = putOfficialBytes(ex, TEXT_ENCODER.encode(`${context.caption}\0`));
      }
      const score =
        typeof context.score === "number" && Number.isFinite(context.score) ? context.score : 0;
      applyFn(targetPtr, titleAlloc[0], descAlloc[0], captionAlloc[0], score);
    } finally {
      freeOfficialBytes(ex, captionAlloc);
      freeOfficialBytes(ex, descAlloc);
      freeOfficialBytes(ex, titleAlloc);
    }
  };

  const withOfficialPcm = <T>(
    ex: OfficialTinyAsrWasmExports,
    pcm: Float32Array,
    fn: (ptr: number) => T,
  ): T => {
    const byteLength = pcm.length * 4;
    const ptr = ex.tinyasr_alloc(byteLength);
    if (ptr <= 0) {
      throw new Error(`TinyASR WASM allocation failed for ${byteLength} bytes.`);
    }
    try {
      const pcmBytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
      new Uint8Array(ex.memory.buffer, ptr, pcmBytes.byteLength).set(pcmBytes);
      return fn(ptr);
    } finally {
      ex.tinyasr_dealloc(ptr, byteLength);
    }
  };

  const createOfficialWithLang = (
    ex: OfficialTinyAsrWasmExports,
    make: (langPtr: number, errPtr: number, errLen: number) => number,
    fallbackError: string,
  ): number => {
    const langBytes = TEXT_ENCODER.encode(`${officialLanguage}\0`);
    const langAlloc = putOfficialBytes(ex, langBytes);
    const errLen = 512;
    const errPtr = ex.tinyasr_alloc(errLen);
    if (errPtr <= 0) {
      freeOfficialBytes(ex, langAlloc);
      throw new Error(`TinyASR WASM allocation failed for ${errLen} bytes.`);
    }
    try {
      new Uint8Array(ex.memory.buffer, errPtr, 1)[0] = 0;
      const ptr = make(langAlloc[0], errPtr, errLen);
      const errMsg = readCString(ex.memory, errPtr).trim();
      if (!ptr) {
        throw new Error(errMsg || fallbackError);
      }
      return ptr;
    } finally {
      freeOfficialBytes(ex, langAlloc);
      ex.tinyasr_dealloc(errPtr, errLen);
    }
  };

  const applyOfficialEvents = (events: readonly OfficialTinyAsrEvent[]): void => {
    for (const event of events) {
      if (event.type === "commit" && Array.isArray(event.words)) {
        committedWords.push(...event.words);
        openWords = [];
        tailWords = [];
        lastEmittedPartial = "";
        const text = formatOfficialWords(event.words);
        if (text.length > 0) {
          options.onEvent?.({
            kind: "commit",
            source: "vad",
            text,
            segments: wordsToSegments(event.words),
          });
        }
      } else if (event.type === "replace" && Array.isArray(event.words)) {
        committedWords = [...event.words];
        openWords = [];
        tailWords = [];
        lastEmittedPartial = "";
        const text = formatOfficialWords(event.words);
        if (text.length > 0) {
          options.onEvent?.({
            kind: "replace",
            source: "model",
            text,
            segments: wordsToSegments(event.words),
          });
        }
      } else if (event.type === "partial") {
        openWords = Array.isArray(event.open) ? event.open : [];
        tailWords = Array.isArray(event.tail) ? event.tail : [];
        const partialText = formatOfficialWords([...openWords, ...tailWords]);
        if (partialText.length > 0 && partialText !== lastEmittedPartial) {
          lastEmittedPartial = partialText;
          options.onEvent?.({
            kind: "partial",
            source: "model",
            text: partialText,
          });
        }
      }
    }
  };

  const disposeInternal = (): void => {
    if (simpleExports && simpleHandle > 0) {
      simpleExports.tinyasr_dispose(simpleHandle);
    }
    simpleHandle = 0;
    simpleExports = null;

    if (officialExports) {
      if (officialSessionPtr > 0) {
        officialExports.tinyasr_session_free(officialSessionPtr);
      }
      if (officialModelsPtr > 0 && typeof officialExports.tinyasr_free === "function") {
        officialExports.tinyasr_free(officialModelsPtr);
      }
    }
    officialSessionPtr = 0;
    officialModelsPtr = 0;
    officialExports = null;
    officialLanguage = "";
    committedWords = [];
    openWords = [];
    tailWords = [];
    lastEmittedPartial = "";
  };

  const ensureSimpleInitialized = (): { exports: ResolvedSimpleWasmExports; handle: number } => {
    if (!simpleExports || simpleHandle <= 0) {
      throw new Error("TinyASR WASM engine is not initialized.");
    }
    return { exports: simpleExports, handle: simpleHandle };
  };

  const feedSimpleChunk = (
    activeExports: ResolvedSimpleWasmExports,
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

      const instantiated = await instantiate(params.wasm, buildDefaultImports(options.imports));
      const instance = isInstantiatedSource(instantiated) ? instantiated.instance : instantiated;

      if (isOfficialTinyAsrModule(instance.exports)) {
        const validated = validateOfficialExports(instance.exports);
        const errLen = 256;
        let modelAlloc: [number, number] = [0, 0];
        let vadAlloc: [number, number] = [0, 0];
        let errPtr = 0;
        let loadedModelsPtr = 0;

        try {
          modelAlloc = putOfficialBytes(validated, new Uint8Array(params.model));
          if (params.vad) {
            vadAlloc = putOfficialBytes(validated, new Uint8Array(params.vad));
          }
          errPtr = validated.tinyasr_alloc(errLen);
          if (errPtr <= 0) {
            throw new Error(`TinyASR WASM allocation failed for ${errLen} bytes.`);
          }
          new Uint8Array(validated.memory.buffer, errPtr, 1)[0] = 0;
          loadedModelsPtr = validated.tinyasr_load(
            modelAlloc[0],
            modelAlloc[1],
            vadAlloc[0],
            vadAlloc[1],
            errPtr,
            errLen,
          );
          const errMsg = readCString(validated.memory, errPtr).trim();
          if (!loadedModelsPtr) {
            throw new Error(errMsg || "TinyASR tinyasr_load failed to initialize model.");
          }
        } finally {
          freeOfficialBytes(validated, modelAlloc);
          freeOfficialBytes(validated, vadAlloc);
          if (errPtr > 0) {
            validated.tinyasr_dealloc(errPtr, errLen);
          }
        }

        officialExports = validated;
        officialModelsPtr = loadedModelsPtr;
        officialLanguage = params.language ?? "en";
        return;
      }

      const validated = validateSimpleExports(instance.exports);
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

      simpleExports = validated;
      simpleHandle = createdHandle;
    },

    startStream(context?: ScribeContext | null): void {
      if (officialExports && officialModelsPtr > 0) {
        if (officialSessionPtr > 0) {
          officialExports.tinyasr_session_free(officialSessionPtr);
          officialSessionPtr = 0;
        }
        committedWords = [];
        openWords = [];
        tailWords = [];
        lastEmittedPartial = "";
        const ex = officialExports;
        officialSessionPtr = createOfficialWithLang(
          ex,
          (langPtr, errPtr, errLen) =>
            ex.tinyasr_session_new(
              officialModelsPtr,
              langPtr,
              ex.tinyasr_clock(),
              DEFAULT_BEAM_WIDTH,
              0,
              errPtr,
              errLen,
            ),
          "TinyASR could not start streaming session.",
        );
        if (context) {
          try {
            applyOfficialContext(ex, ex.tinyasr_session_set_context, officialSessionPtr, context);
          } catch (error) {
            ex.tinyasr_session_free(officialSessionPtr);
            officialSessionPtr = 0;
            throw error;
          }
        }
        return;
      }

      const { exports: activeExports, handle: activeHandle } = ensureSimpleInitialized();
      const status = activeExports.tinyasr_reset(activeHandle);
      if (status !== 0) {
        throw new Error(`TinyASR tinyasr_reset failed with status ${status}.`);
      }
    },

    setContext(context: ScribeContext | null): void {
      if (officialExports && officialSessionPtr > 0) {
        applyOfficialContext(
          officialExports,
          officialExports.tinyasr_session_set_context,
          officialSessionPtr,
          context,
        );
      }
    },

    pushAudio(chunk: Float32Array): string | null {
      if (officialExports && officialModelsPtr > 0) {
        if (chunk.length === 0) {
          return null;
        }
        if (officialSessionPtr <= 0) {
          throw new Error("TinyASR streaming session is not active.");
        }
        const ex = officialExports;
        const jsonPtr = withOfficialPcm(ex, chunk, (pcmPtr) =>
          ex.tinyasr_session_push(officialSessionPtr, pcmPtr, chunk.length),
        );
        const events = parseOfficialJsonArray<OfficialTinyAsrEvent>(
          readCString(ex.memory, jsonPtr),
        );
        applyOfficialEvents(events);
        const combined = formatOfficialWords([...committedWords, ...openWords, ...tailWords]);
        return combined.length > 0 ? combined : null;
      }

      const { exports: activeExports, handle: activeHandle } = ensureSimpleInitialized();
      if (chunk.length === 0) {
        return null;
      }
      feedSimpleChunk(activeExports, activeHandle, chunk);
      if (typeof activeExports.tinyasr_get_partial !== "function") {
        return null;
      }
      const ptr = activeExports.tinyasr_get_partial(activeHandle);
      const text = readCStringAndFree(activeExports, ptr).trim();
      return text.length > 0 ? text : null;
    },

    stopStream(): TranscriptionResult {
      if (officialExports && officialModelsPtr > 0) {
        if (officialSessionPtr <= 0) {
          return {
            transcript: formatOfficialWords(committedWords),
            segments: wordsToSegments(committedWords),
          };
        }
        const ex = officialExports;
        const activeSession = officialSessionPtr;
        officialSessionPtr = 0;
        try {
          const jsonPtr = ex.tinyasr_session_finish(activeSession);
          const events = parseOfficialJsonArray<OfficialTinyAsrEvent>(
            readCString(ex.memory, jsonPtr),
          );
          applyOfficialEvents(events);
          return {
            transcript: formatOfficialWords(committedWords),
            segments: wordsToSegments(committedWords),
          };
        } finally {
          ex.tinyasr_session_free(activeSession);
        }
      }

      const { exports: activeExports, handle: activeHandle } = ensureSimpleInitialized();
      const ptr = activeExports.tinyasr_finalize(activeHandle);
      const rawText = readCStringAndFree(activeExports, ptr);
      return normalizeTranscriptionResult(rawText);
    },

    transcribeBuffer(pcm16k: Float32Array, context?: ScribeContext | null): TranscriptionResult {
      if (pcm16k.length === 0) {
        return { transcript: "", segments: [] };
      }

      if (officialExports && officialModelsPtr > 0) {
        const ex = officialExports;
        const filePtr = createOfficialWithLang(
          ex,
          (langPtr, errPtr, errLen) =>
            ex.tinyasr_file_new(officialModelsPtr, langPtr, DEFAULT_BEAM_WIDTH, errPtr, errLen),
          "TinyASR could not start file transcription.",
        );
        const words: OfficialTinyAsrWord[] = [];

        const drain = (): void => {
          for (
            let ptr = ex.tinyasr_file_next(filePtr);
            ptr !== 0;
            ptr = ex.tinyasr_file_next(filePtr)
          ) {
            const batch = parseOfficialJsonArray<OfficialTinyAsrWord>(readCString(ex.memory, ptr));
            words.push(...batch);
          }
        };

        try {
          if (context) {
            applyOfficialContext(ex, ex.tinyasr_file_set_context, filePtr, context);
          }
          for (let offset = 0; offset < pcm16k.length; offset += FILE_CHUNK_SAMPLES) {
            const slice = pcm16k.subarray(
              offset,
              Math.min(offset + FILE_CHUNK_SAMPLES, pcm16k.length),
            );
            withOfficialPcm(ex, slice, (pcmPtr) =>
              ex.tinyasr_file_push(filePtr, pcmPtr, slice.length),
            );
            drain();
          }
          ex.tinyasr_file_finish(filePtr);
          drain();
          return {
            transcript: formatOfficialWords(words),
            segments: wordsToSegments(words),
          };
        } finally {
          ex.tinyasr_file_free(filePtr);
        }
      }

      const { exports: activeExports, handle: activeHandle } = ensureSimpleInitialized();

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
      feedSimpleChunk(activeExports, activeHandle, pcm16k);
      const ptr = activeExports.tinyasr_finalize(activeHandle);
      const rawText = readCStringAndFree(activeExports, ptr);
      return normalizeTranscriptionResult(rawText);
    },

    dispose(): void {
      disposeInternal();
    },
  };
}
