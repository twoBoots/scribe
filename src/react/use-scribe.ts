import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { createScribe } from "../core/scribe.js";
import type {
  ScribeAudioInput,
  ScribeController,
  ScribeOptions,
  ScribeState,
  TranscriptionResult,
} from "../core/types.js";

export type UseScribeOptions = ScribeOptions;

export interface UseScribeReturn extends ScribeState {
  load: (signal?: AbortSignal) => Promise<void>;
  start: () => Promise<void>;
  stop: () => Promise<TranscriptionResult>;
  transcribe: (audio: ScribeAudioInput) => Promise<TranscriptionResult>;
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

  const state = useSyncExternalStore(subscribe, getSnapshot);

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

  const start = useCallback((): Promise<void> => getController().start(), [getController]);

  const stop = useCallback(
    (): Promise<TranscriptionResult> => getController().stop(),
    [getController],
  );

  const transcribe = useCallback(
    (audio: ScribeAudioInput): Promise<TranscriptionResult> => getController().transcribe(audio),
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
    reset,
    destroy,
  };
}
