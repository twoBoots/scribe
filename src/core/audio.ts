import {
  createPermissionDeniedError,
  createTranscriptionError,
  createUnsupportedEnvironmentError,
} from "./errors.js";
import type { MicCaptureController, ScribeAudioInput } from "./types.js";

export const TARGET_SAMPLE_RATE = 16_000;

export interface MicCaptureOptions {
  bufferSize?: number;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  audioContextFactory?: () => AudioContext;
}

function getDefaultAudioContextFactory(): (() => AudioContext) | undefined {
  if (typeof globalThis.AudioContext === "function") {
    return () => new globalThis.AudioContext();
  }
  return undefined;
}

function getDefaultGetUserMedia():
  | ((constraints: MediaStreamConstraints) => Promise<MediaStream>)
  | undefined {
  const mediaDevices = globalThis.navigator?.mediaDevices;
  if (mediaDevices && typeof mediaDevices.getUserMedia === "function") {
    return (constraints) => mediaDevices.getUserMedia(constraints);
  }
  return undefined;
}

function isPermissionDeniedError(error: unknown): boolean {
  if (error instanceof DOMException) {
    return error.name === "NotAllowedError" || error.name === "PermissionDeniedError";
  }
  if (error instanceof Error) {
    return error.name === "NotAllowedError" || error.name === "PermissionDeniedError";
  }
  return false;
}

export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) {
    return new Float32Array(0);
  }
  if (channels.length === 1) {
    return new Float32Array(channels[0]!);
  }

  const length = channels[0]!.length;
  const output = new Float32Array(length);
  const channelCount = channels.length;

  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let c = 0; c < channelCount; c += 1) {
      sum += channels[c]![i] ?? 0;
    }
    output[i] = sum / channelCount;
  }

  return output;
}

export function resampleTo16kMono(input: Float32Array, sourceSampleRate: number): Float32Array {
  if (input.length === 0) {
    return new Float32Array(0);
  }
  if (!Number.isFinite(sourceSampleRate) || sourceSampleRate <= 0) {
    throw new RangeError(`Invalid sourceSampleRate: ${sourceSampleRate}`);
  }
  if (sourceSampleRate === TARGET_SAMPLE_RATE) {
    return new Float32Array(input);
  }

  const ratio = sourceSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i += 1) {
    const position = i * ratio;
    const leftIndex = Math.floor(position);
    const rightIndex = Math.min(leftIndex + 1, input.length - 1);
    const weight = position - leftIndex;
    const leftSample = input[leftIndex] ?? 0;
    const rightSample = input[rightIndex] ?? leftSample;
    output[i] = leftSample + (rightSample - leftSample) * weight;
  }

  return output;
}

export async function decodeAudioTo16kMono(
  input: ScribeAudioInput,
  audioContextFactory?: () => AudioContext,
): Promise<Float32Array> {
  if (input instanceof Float32Array) {
    return new Float32Array(input);
  }

  const factory = audioContextFactory ?? getDefaultAudioContextFactory();
  if (!factory) {
    throw createUnsupportedEnvironmentError("AudioContext is unavailable in this environment.");
  }

  const rawBuffer = input instanceof ArrayBuffer ? input.slice(0) : await input.arrayBuffer();
  const context = factory();

  try {
    const decoded = await context.decodeAudioData(rawBuffer);
    const channels: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c += 1) {
      channels.push(decoded.getChannelData(c));
    }
    const mono = mixToMono(channels);
    return resampleTo16kMono(mono, decoded.sampleRate);
  } catch (error) {
    throw createTranscriptionError(error);
  } finally {
    await context.close();
  }
}

export function createMicCapture(options: MicCaptureOptions = {}): MicCaptureController {
  const bufferSize = options.bufferSize ?? 4096;
  let stream: MediaStream | null = null;
  let context: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let generation = 0;

  const cleanup = async (): Promise<void> => {
    generation += 1;
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
      processor = null;
    }
    if (source) {
      source.disconnect();
      source = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stream = null;
    }
    if (context) {
      const ctx = context;
      context = null;
      await ctx.close();
    }
  };

  return {
    async start(onChunk: (chunk: Float32Array) => void): Promise<void> {
      const getUserMedia =
        "getUserMedia" in options ? options.getUserMedia : getDefaultGetUserMedia();
      if (!getUserMedia) {
        throw createUnsupportedEnvironmentError(
          "navigator.mediaDevices.getUserMedia is unavailable.",
        );
      }

      const audioContextFactory = options.audioContextFactory ?? getDefaultAudioContextFactory();
      if (!audioContextFactory) {
        throw createUnsupportedEnvironmentError("AudioContext is unavailable in this environment.");
      }

      const startGeneration = generation;
      let acquiredStream: MediaStream;
      try {
        acquiredStream = await getUserMedia({ audio: true });
      } catch (error) {
        if (isPermissionDeniedError(error)) {
          throw createPermissionDeniedError(error);
        }
        throw createTranscriptionError(error);
      }

      if (startGeneration !== generation) {
        for (const track of acquiredStream.getTracks()) {
          track.stop();
        }
        return;
      }

      stream = acquiredStream;

      try {
        context = audioContextFactory();
        source = context.createMediaStreamSource(stream);
        processor = context.createScriptProcessor(bufferSize, 1, 1);
        const sampleRate = context.sampleRate;

        processor.onaudioprocess = (event) => {
          const channelData = event.inputBuffer.getChannelData(0);
          const resampled = resampleTo16kMono(channelData, sampleRate);
          if (resampled.length > 0) {
            onChunk(resampled);
          }
        };

        source.connect(processor);
        processor.connect(context.destination);
      } catch (error) {
        await cleanup();
        throw createTranscriptionError(error);
      }
    },

    async stop(): Promise<void> {
      await cleanup();
    },
  };
}
