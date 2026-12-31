import { getCurrentScope, onScopeDispose, shallowReadonly, shallowRef, type ShallowRef } from "vue";
import { createScribe } from "../core/scribe.js";
import type {
  DownloadProgress,
  ScribeAudioInput,
  ScribeContext,
  ScribeErrorLike,
  ScribeOptions,
  ScribeStartOptions,
  ScribeState,
  ScribeStatus,
  ScribeTranscribeOptions,
  ScribeTranscriptEvent,
  TranscriptSegment,
  TranscriptionResult,
} from "../core/types.js";

export type UseScribeOptions = ScribeOptions;

export interface UseScribeReturn {
  status: Readonly<ShallowRef<ScribeStatus>>;
  isReady: Readonly<ShallowRef<boolean>>;
  isListening: Readonly<ShallowRef<boolean>>;
  isLoading: Readonly<ShallowRef<boolean>>;
  progress: Readonly<ShallowRef<DownloadProgress | null>>;
  partialTranscript: Readonly<ShallowRef<string>>;
  transcript: Readonly<ShallowRef<string>>;
  segments: Readonly<ShallowRef<TranscriptSegment[]>>;
  events: Readonly<ShallowRef<ScribeTranscriptEvent[]>>;
  error: Readonly<ShallowRef<ScribeErrorLike | null>>;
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
  const controller = createScribe(options);
  const initial = controller.getState();

  const status = shallowRef<ScribeStatus>(initial.status);
  const isReady = shallowRef<boolean>(initial.isReady);
  const isListening = shallowRef<boolean>(initial.isListening);
  const isLoading = shallowRef<boolean>(initial.isLoading);
  const progress = shallowRef<DownloadProgress | null>(initial.progress);
  const partialTranscript = shallowRef<string>(initial.partialTranscript);
  const transcript = shallowRef<string>(initial.transcript);
  const segments = shallowRef<TranscriptSegment[]>(initial.segments);
  const events = shallowRef<ScribeTranscriptEvent[]>(initial.events);
  const error = shallowRef<ScribeErrorLike | null>(initial.error);

  const syncState = (next: ScribeState): void => {
    if (status.value !== next.status) {
      status.value = next.status;
    }
    if (isReady.value !== next.isReady) {
      isReady.value = next.isReady;
    }
    if (isListening.value !== next.isListening) {
      isListening.value = next.isListening;
    }
    if (isLoading.value !== next.isLoading) {
      isLoading.value = next.isLoading;
    }
    if (progress.value !== next.progress) {
      progress.value = next.progress;
    }
    if (partialTranscript.value !== next.partialTranscript) {
      partialTranscript.value = next.partialTranscript;
    }
    if (transcript.value !== next.transcript) {
      transcript.value = next.transcript;
    }
    if (segments.value !== next.segments) {
      segments.value = next.segments;
    }
    if (events.value !== next.events) {
      events.value = next.events;
    }
    if (error.value !== next.error) {
      error.value = next.error;
    }
  };

  const unsubscribe = controller.subscribe(syncState);
  let destroyed = false;
  let inFlightDestroy: Promise<void> | null = null;

  const load = (signal?: AbortSignal): Promise<void> => controller.load(signal);
  const start = (startOptions?: ScribeStartOptions): Promise<void> =>
    controller.start(startOptions);
  const stop = (): Promise<TranscriptionResult> => controller.stop();
  const transcribe = (
    audio: ScribeAudioInput,
    transcribeOptions?: ScribeTranscribeOptions,
  ): Promise<TranscriptionResult> => controller.transcribe(audio, transcribeOptions);
  const setContext = (context: ScribeContext | null): Promise<void> =>
    controller.setContext(context);
  const reset = (): void => {
    controller.reset();
  };
  const destroy = (): Promise<void> => {
    if (destroyed) {
      return inFlightDestroy ?? Promise.resolve();
    }
    destroyed = true;
    unsubscribe();
    const runDestroy = async (): Promise<void> => {
      try {
        await controller.destroy();
      } finally {
        inFlightDestroy = null;
      }
    };
    inFlightDestroy = runDestroy();
    return inFlightDestroy;
  };

  if (getCurrentScope()) {
    onScopeDispose(() => {
      void destroy().catch(() => {});
    });
  }

  return {
    status: shallowReadonly(status),
    isReady: shallowReadonly(isReady),
    isListening: shallowReadonly(isListening),
    isLoading: shallowReadonly(isLoading),
    progress: shallowReadonly(progress),
    partialTranscript: shallowReadonly(partialTranscript),
    transcript: shallowReadonly(transcript),
    segments: shallowReadonly(segments),
    events: shallowReadonly(events),
    error: shallowReadonly(error),
    load,
    start,
    stop,
    transcribe,
    setContext,
    reset,
    destroy,
  };
}
