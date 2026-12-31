import { loadScribeAssets } from "./asset-loader.js";
import { createMicCapture, decodeAudioTo16kMono } from "./audio.js";
import {
  createEngineInitError,
  createInvalidStateError,
  createTranscriptionError,
  isScribeError,
} from "./errors.js";
import type {
  MicCaptureController,
  ScribeAudioInput,
  ScribeContext,
  ScribeController,
  ScribeErrorLike,
  ScribeListener,
  ScribeOptions,
  ScribeStartOptions,
  ScribeState,
  ScribeStatus,
  ScribeTranscribeOptions,
  ScribeTranscriptEvent,
  ScribeTranscriptEventPayload,
  TinyAsrRuntime,
  TranscriptionResult,
} from "./types.js";
import { createWorkerTinyAsrRuntime } from "./worker-runtime.js";

function buildState(status: ScribeStatus, prev?: Partial<ScribeState>): ScribeState {
  return {
    status,
    isReady: status === "ready" || status === "listening" || status === "transcribing",
    isListening: status === "listening",
    isLoading: status === "loading",
    progress: prev?.progress ?? null,
    partialTranscript: prev?.partialTranscript ?? "",
    transcript: prev?.transcript ?? "",
    segments: prev?.segments ?? [],
    events: prev?.events ?? [],
    error: prev?.error ?? null,
  };
}

function joinTranscriptText(existing: string, addition: string): string {
  const left = existing.trim();
  const right = addition.trim();
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }
  return `${left} ${right}`;
}

function toScribeError(
  error: unknown,
  fallback: (cause: unknown) => ScribeErrorLike,
): ScribeErrorLike {
  return isScribeError(error) ? error : fallback(error);
}

export function createScribe(options: ScribeOptions): ScribeController {
  const listeners = new Set<ScribeListener>();
  let state: ScribeState = buildState("idle");
  let runtime: TinyAsrRuntime | null = null;
  let micCapture: MicCaptureController | null = null;
  let loadPromise: Promise<void> | null = null;
  let startPromise: Promise<void> | null = null;
  let loadAbortController: AbortController | null = null;
  let isModelLoaded = false;
  let destroyed = false;
  let nextEventId = 1;
  let activeContext: ScribeContext | null = options.context ?? null;

  const emit = (next: ScribeState): void => {
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  };

  const setStatus = (status: ScribeStatus, patch: Partial<ScribeState> = {}): void => {
    emit(buildState(status, { ...state, ...patch }));
  };

  const appendEvent = (payload: ScribeTranscriptEventPayload): ScribeTranscriptEvent[] => {
    const entry: ScribeTranscriptEvent = {
      ...payload,
      id: nextEventId,
      timestampMs: Date.now(),
    };
    nextEventId += 1;
    return [...state.events, entry];
  };

  const handleRuntimeEvent = (event: ScribeTranscriptEventPayload): void => {
    if (destroyed) {
      return;
    }

    const events = appendEvent(event);

    if (event.kind === "partial") {
      setStatus(state.status, {
        partialTranscript: event.text,
        events,
      });
      return;
    }

    if (event.kind === "commit") {
      const committedText = event.text.trim();
      const nextTranscript = joinTranscriptText(state.transcript, committedText);
      const addedSegments =
        event.segments && event.segments.length > 0
          ? event.segments
          : committedText
            ? [{ text: committedText, isFinal: true }]
            : [];
      setStatus(state.status, {
        partialTranscript: "",
        transcript: nextTranscript,
        segments: [...state.segments, ...addedSegments],
        events,
      });
      return;
    }

    if (event.kind === "replace") {
      const replacedText = event.text.trim();
      const nextSegments =
        event.segments ?? (replacedText ? [{ text: replacedText, isFinal: true }] : []);
      setStatus(state.status, {
        partialTranscript: "",
        transcript: replacedText,
        segments: nextSegments,
        events,
      });
      return;
    }

    const finalText = event.text.trim();
    setStatus(state.status, {
      partialTranscript: "",
      transcript: finalText,
      segments: event.segments ?? state.segments,
      events,
    });
  };

  const ensureNotDestroyed = (): void => {
    if (destroyed) {
      throw createInvalidStateError("Scribe instance has been destroyed.");
    }
  };

  const load = async (externalSignal?: AbortSignal): Promise<void> => {
    ensureNotDestroyed();
    if (isModelLoaded && runtime) {
      return;
    }
    if (loadPromise) {
      return loadPromise;
    }

    const internalAbort = new AbortController();
    loadAbortController = internalAbort;

    const onExternalAbort = (): void => {
      internalAbort.abort(externalSignal?.reason);
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        internalAbort.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    setStatus("loading", { error: null, progress: null });

    const runLoad = async (): Promise<void> => {
      try {
        const assets = await loadScribeAssets({
          wasmUrl: options.wasmUrl,
          modelUrl: options.modelUrl,
          vadUrl: options.vadUrl,
          cache: options.cache,
          cacheName: options.cacheName,
          fetcher: options.fetcher,
          signal: internalAbort.signal,
          onProgress: (progress) => {
            if (!destroyed) {
              setStatus("loading", { progress });
            }
          },
        });

        ensureNotDestroyed();

        const nextRuntime = options.runtimeFactory
          ? options.runtimeFactory()
          : createWorkerTinyAsrRuntime({ workerUrl: options.workerUrl });

        runtime = nextRuntime;

        await nextRuntime.init(
          {
            wasm: assets.wasm,
            model: assets.model,
            vad: assets.vad,
            language: options.language,
          },
          {
            onPartial: (text) => {
              if (!destroyed) {
                setStatus(state.status, { partialTranscript: text });
              }
            },
            onFinal: (result) => {
              if (!destroyed) {
                setStatus(state.status, {
                  partialTranscript: "",
                  transcript: result.transcript,
                  segments: result.segments,
                });
              }
            },
            onEvent: handleRuntimeEvent,
            onError: (err) => {
              if (!destroyed) {
                setStatus("error", {
                  error: toScribeError(err, createTranscriptionError),
                });
              }
            },
          },
        );

        if (destroyed) {
          if (runtime === nextRuntime) {
            runtime = null;
          }
          await nextRuntime.dispose();
          throw createInvalidStateError("Scribe instance has been destroyed.");
        }

        isModelLoaded = true;
        setStatus("ready", { error: null });
      } catch (error) {
        if (runtime && !isModelLoaded) {
          const failedRuntime = runtime;
          runtime = null;
          await failedRuntime.dispose();
        }
        const scribeError = toScribeError(error, createEngineInitError);
        if (!destroyed) {
          setStatus("error", { error: scribeError });
        }
        throw scribeError;
      } finally {
        externalSignal?.removeEventListener("abort", onExternalAbort);
        if (loadAbortController === internalAbort) {
          loadAbortController = null;
        }
        loadPromise = null;
      }
    };

    loadPromise = runLoad();
    return loadPromise;
  };

  const setContext = async (context: ScribeContext | null): Promise<void> => {
    ensureNotDestroyed();
    activeContext = context;
    if (state.status === "listening" && runtime?.setContext) {
      await runtime.setContext(activeContext);
    }
  };

  const start = async (startOptions?: ScribeStartOptions): Promise<void> => {
    ensureNotDestroyed();
    if (state.status === "listening") {
      return;
    }
    if (state.status === "transcribing") {
      throw createInvalidStateError("Cannot start microphone capture while transcribing.");
    }
    if (startPromise) {
      return startPromise;
    }

    const effectiveContext: ScribeContext | null =
      startOptions && "context" in startOptions ? (startOptions.context ?? null) : activeContext;

    const runStart = async (): Promise<void> => {
      if (!isModelLoaded || !runtime) {
        await load();
      }
      ensureNotDestroyed();

      const activeRuntime = runtime;
      if (!activeRuntime) {
        throw createInvalidStateError("TinyASR runtime is not initialized.");
      }

      const capture = options.micCaptureFactory ? options.micCaptureFactory() : createMicCapture();
      micCapture = capture;

      let streamStarted = false;
      try {
        await capture.start((chunk) => {
          if (streamStarted && !destroyed) {
            activeRuntime.pushAudio(chunk);
          }
        });
        ensureNotDestroyed();
        await activeRuntime.startStream(effectiveContext);
        ensureNotDestroyed();
        streamStarted = true;
        setStatus("listening", { error: null, partialTranscript: "" });
      } catch (error) {
        streamStarted = false;
        await capture.stop();
        if (micCapture === capture) {
          micCapture = null;
        }
        const scribeError = toScribeError(error, createTranscriptionError);
        if (!destroyed) {
          setStatus("error", { error: scribeError });
        }
        throw scribeError;
      } finally {
        startPromise = null;
      }
    };

    startPromise = runStart();
    return startPromise;
  };

  const stop = async (): Promise<TranscriptionResult> => {
    ensureNotDestroyed();

    if (micCapture) {
      const capture = micCapture;
      micCapture = null;
      await capture.stop();
    }

    if (!runtime) {
      throw createInvalidStateError("TinyASR runtime is not initialized.");
    }

    try {
      const result = await runtime.stopStream();
      ensureNotDestroyed();
      const trimmedFinal = result.transcript.trim();
      const lastEvent = state.events[state.events.length - 1];
      const alreadyFinalized =
        lastEvent?.kind === "final" && lastEvent.text.trim() === trimmedFinal;
      const events =
        trimmedFinal && !alreadyFinalized
          ? appendEvent({
              kind: "final",
              source: "model",
              text: result.transcript,
              segments: result.segments,
            })
          : state.events;
      setStatus("ready", {
        partialTranscript: "",
        transcript: result.transcript,
        segments: result.segments,
        events,
        error: null,
      });
      return result;
    } catch (error) {
      const scribeError = toScribeError(error, createTranscriptionError);
      if (!destroyed) {
        setStatus("error", { error: scribeError });
      }
      throw scribeError;
    }
  };

  const transcribe = async (
    audio: ScribeAudioInput,
    transcribeOptions?: ScribeTranscribeOptions,
  ): Promise<TranscriptionResult> => {
    ensureNotDestroyed();
    if (state.status === "listening" || state.status === "transcribing") {
      throw createInvalidStateError(`Cannot transcribe while status is '${state.status}'.`);
    }
    if (!isModelLoaded || !runtime) {
      await load();
    }
    ensureNotDestroyed();

    if (!runtime) {
      throw createInvalidStateError("TinyASR runtime is not initialized.");
    }

    const effectiveContext: ScribeContext | null =
      transcribeOptions && "context" in transcribeOptions
        ? (transcribeOptions.context ?? null)
        : activeContext;

    setStatus("transcribing", { error: null, partialTranscript: "" });

    try {
      const decode = options.audioDecoder ?? decodeAudioTo16kMono;
      const pcm16k = await decode(audio);
      ensureNotDestroyed();
      const activeRuntime = runtime;
      if (!activeRuntime) {
        throw createInvalidStateError("TinyASR runtime is not initialized.");
      }
      const result = await activeRuntime.transcribeBuffer(pcm16k, effectiveContext);
      ensureNotDestroyed();
      const trimmedFinal = result.transcript.trim();
      const lastEvent = state.events[state.events.length - 1];
      const alreadyFinalized =
        lastEvent?.kind === "final" && lastEvent.text.trim() === trimmedFinal;
      const events =
        trimmedFinal && !alreadyFinalized
          ? appendEvent({
              kind: "final",
              source: "model",
              text: result.transcript,
              segments: result.segments,
            })
          : state.events;
      setStatus("ready", {
        partialTranscript: "",
        transcript: result.transcript,
        segments: result.segments,
        events,
        error: null,
      });
      return result;
    } catch (error) {
      const scribeError = toScribeError(error, createTranscriptionError);
      if (!destroyed) {
        setStatus("error", { error: scribeError });
      }
      throw scribeError;
    }
  };

  const reset = (): void => {
    if (destroyed) {
      return;
    }
    const nextStatus: ScribeStatus =
      state.status === "listening" || state.status === "loading" || state.status === "transcribing"
        ? state.status
        : isModelLoaded
          ? "ready"
          : "idle";
    setStatus(nextStatus, {
      partialTranscript: "",
      transcript: "",
      segments: [],
      events: [],
      error: null,
    });
  };

  const destroy = async (): Promise<void> => {
    if (destroyed) {
      return;
    }
    destroyed = true;

    loadAbortController?.abort();
    loadAbortController = null;

    if (micCapture) {
      const capture = micCapture;
      micCapture = null;
      await capture.stop();
    }

    if (runtime) {
      const activeRuntime = runtime;
      runtime = null;
      await activeRuntime.dispose();
    }

    isModelLoaded = false;
    listeners.clear();
  };

  return {
    getState: () => state,
    subscribe(listener: ScribeListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    start,
    stop,
    transcribe,
    setContext,
    reset,
    destroy,
  };
}
