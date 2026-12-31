import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { createScribe } from "../core/scribe.js";
import type {
  ScribeAudioInput,
  ScribeContext,
  ScribeController,
  ScribeOptions,
  ScribeStartOptions,
  ScribeState,
  ScribeTranscribeOptions,
  ScribeTranscriptEvent,
  TranscriptSegment,
  TranscriptionResult,
} from "../core/types.js";

const EMPTY_SEGMENTS: readonly TranscriptSegment[] = Object.freeze([]);
const EMPTY_EVENTS: readonly ScribeTranscriptEvent[] = Object.freeze([]);

const SERVER_SNAPSHOT: ScribeState = Object.freeze({
  status: "idle",
  isReady: false,
  isListening: false,
  isLoading: false,
  progress: null,
  partialTranscript: "",
  transcript: "",
  segments: EMPTY_SEGMENTS as TranscriptSegment[],
  events: EMPTY_EVENTS as ScribeTranscriptEvent[],
  error: null,
});

function getServerSnapshot(): ScribeState {
  return SERVER_SNAPSHOT;
}

export type UseScribeOptions = ScribeOptions;

export interface UseScribeReturn extends ScribeState {
  load: (signal?: AbortSignal) => Promise<void>;
  start: (options?: ScribeStartOptions) => Promise<void>;
  stop: () => Promise<TranscriptionResult>;
  transcribe: (
    audio: ScribeAudioInput,
    options?: ScribeTranscribeOptions,
  ) => Promise<TranscriptionResult>;
  setContext: (context: ScribeContext | null) => Promise<void>;
  reset: () => void;
  destroy: () => Promise<void>;
}

export function useScribe(options: UseScribeOptions): UseScribeReturn {
  const optionsRef = useRef<UseScribeOptions>(options);
  optionsRef.current = options;

  const controllerRef = useRef<ScribeController | null>(null);

  const getController = useCallback((): ScribeController => {
    if (!controllerRef.current) {
      controllerRef.current = createScribe(optionsRef.current);
    }
    return controllerRef.current;
  }, []);

  const subscribe = useCallback(
    (onStoreChange: () => void): (() => void) => getController().subscribe(onStoreChange),
    [getController],
  );

  const getSnapshot = useCallback((): ScribeState => getController().getState(), [getController]);

  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    return () => {
      const controller = controllerRef.current;
      controllerRef.current = null;
      if (controller) {
        void controller.destroy().catch(() => {});
      }
    };
  }, []);

  const load = useCallback(
    (signal?: AbortSignal): Promise<void> => getController().load(signal),
    [getController],
  );

  const start = useCallback(
    (startOptions?: ScribeStartOptions): Promise<void> => getController().start(startOptions),
    [getController],
  );

  const stop = useCallback(
    (): Promise<TranscriptionResult> => getController().stop(),
    [getController],
  );

  const transcribe = useCallback(
    (
      audio: ScribeAudioInput,
      transcribeOptions?: ScribeTranscribeOptions,
    ): Promise<TranscriptionResult> => getController().transcribe(audio, transcribeOptions),
    [getController],
  );

  const setContext = useCallback(
    (context: ScribeContext | null): Promise<void> => getController().setContext(context),
    [getController],
  );

  const reset = useCallback((): void => {
    getController().reset();
  }, [getController]);

  const destroy = useCallback((): Promise<void> => {
    if (!controllerRef.current) {
      return Promise.resolve();
    }
    return controllerRef.current.destroy();
  }, []);

  return {
    ...state,
    load,
    start,
    stop,
    transcribe,
    setContext,
    reset,
    destroy,
  };
}
