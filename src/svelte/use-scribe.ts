import { onDestroy } from "svelte";
import type { Readable } from "svelte/store";
import { createScribe } from "../core/index.js";
import type {
  ScribeAudioInput,
  ScribeOptions,
  ScribeState,
  TranscriptionResult,
} from "../core/index.js";

export type UseScribeOptions = ScribeOptions;

export interface SvelteScribeStore extends Readable<ScribeState> {
  load(signal?: AbortSignal): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<TranscriptionResult>;
  transcribe(audio: ScribeAudioInput): Promise<TranscriptionResult>;
  reset(): void;
  destroy(): Promise<void>;
}

export function useScribe(options: UseScribeOptions): SvelteScribeStore {
  const controller = createScribe(options);

  const disposeSafely = async (): Promise<void> => {
    try {
      await controller.destroy();
    } catch {
      // Suppress disposal rejections during component teardown.
    }
  };

  try {
    onDestroy(() => {
      void disposeSafely();
    });
  } catch {
    // Called outside Svelte component initialization (e.g., module scope, SSR, or unit tests).
    // Caller is responsible for invoking destroy() manually when done.
  }

  return {
    subscribe: (run: (value: ScribeState) => void): (() => void) => {
      const unsubscribe = controller.subscribe(run);
      try {
        run(controller.getState());
      } catch (error) {
        unsubscribe();
        throw error;
      }
      return unsubscribe;
    },
    load: (signal?: AbortSignal): Promise<void> => controller.load(signal),
    start: (): Promise<void> => controller.start(),
    stop: (): Promise<TranscriptionResult> => controller.stop(),
    transcribe: (audio: ScribeAudioInput): Promise<TranscriptionResult> =>
      controller.transcribe(audio),
    reset: (): void => {
      controller.reset();
    },
    destroy: (): Promise<void> => controller.destroy(),
  };
}
