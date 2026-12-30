import { describe, expect, it, vi } from "vitest";
import {
  TARGET_SAMPLE_RATE,
  createMicCapture,
  decodeAudioTo16kMono,
  mixToMono,
  resampleTo16kMono,
} from "./audio.js";
import { ScribeError } from "./errors.js";

describe("audio utilities", () => {
  describe("mixToMono", () => {
    it("should return empty Float32Array when no channels are provided", () => {
      expect(mixToMono([])).toEqual(new Float32Array(0));
    });

    it("should return a copy of the single channel when already mono", () => {
      const mono = new Float32Array([0.25, -0.5, 0.75]);
      const result = mixToMono([mono]);
      expect(result).toEqual(mono);
      expect(result).not.toBe(mono);
    });

    it("should average stereo channels into mono", () => {
      const left = new Float32Array([1, 0, -1]);
      const right = new Float32Array([0, 1, -1]);
      const result = mixToMono([left, right]);
      expect(Array.from(result)).toEqual([0.5, 0.5, -1]);
    });
  });

  describe("resampleTo16kMono", () => {
    it("should return a copy when source sample rate is already 16 kHz", () => {
      const input = new Float32Array([0.1, 0.2, 0.3]);
      const output = resampleTo16kMono(input, TARGET_SAMPLE_RATE);
      expect(output).toEqual(input);
      expect(output).not.toBe(input);
    });

    it("should downsample 48 kHz audio to 16 kHz at 1/3 length", () => {
      const input = new Float32Array(48);
      for (let i = 0; i < input.length; i += 1) {
        input[i] = i / 48;
      }
      const output = resampleTo16kMono(input, 48_000);
      expect(output.length).toBe(16);
      expect(output[0]).toBeCloseTo(0, 5);
      expect(output[output.length - 1]).toBeCloseTo(input[input.length - 1]!, 1);
    });

    it("should throw RangeError for non-positive or non-finite sample rates", () => {
      expect(() => resampleTo16kMono(new Float32Array([0.1, 0.2]), 0)).toThrow(RangeError);
      expect(() => resampleTo16kMono(new Float32Array([0.1, 0.2]), -16_000)).toThrow(RangeError);
      expect(() => resampleTo16kMono(new Float32Array([0.1, 0.2]), Number.NaN)).toThrow(RangeError);
    });

    it("should return empty Float32Array for empty input", () => {
      expect(resampleTo16kMono(new Float32Array(0), 48_000)).toEqual(new Float32Array(0));
    });
  });

  describe("decodeAudioTo16kMono", () => {
    it("should clone Float32Array input so caller buffers are not detached on transfer", async () => {
      const pcm = new Float32Array([0.1, -0.2, 0.3]);
      const result = await decodeAudioTo16kMono(pcm);
      expect(result).toEqual(pcm);
      expect(result).not.toBe(pcm);
    });

    it("should decode ArrayBuffer and Blob via AudioContext and resample to 16 kHz mono", async () => {
      const close = vi.fn(async () => {});
      const left = new Float32Array([1, 1, 1, 1, 1, 1]);
      const right = new Float32Array([0, 0, 0, 0, 0, 0]);
      const decodeAudioData = vi.fn(async () => ({
        sampleRate: 32_000,
        numberOfChannels: 2,
        getChannelData: (index: number) => (index === 0 ? left : right),
      }));

      const audioContextFactory = () =>
        ({
          decodeAudioData,
          close,
        }) as unknown as AudioContext;

      const fromBuffer = await decodeAudioTo16kMono(new ArrayBuffer(8), audioContextFactory);
      expect(fromBuffer.length).toBe(3);
      expect(fromBuffer[0]).toBeCloseTo(0.5, 5);
      expect(close).toHaveBeenCalledTimes(1);

      const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "audio/wav" });
      const fromBlob = await decodeAudioTo16kMono(blob, audioContextFactory);
      expect(fromBlob.length).toBe(3);
      expect(close).toHaveBeenCalledTimes(2);
    });

    it("should throw UNSUPPORTED_ENVIRONMENT if AudioContext is unavailable", async () => {
      await expect(decodeAudioTo16kMono(new ArrayBuffer(4))).rejects.toMatchObject({
        name: "ScribeError",
        code: "UNSUPPORTED_ENVIRONMENT",
      });
    });
  });

  describe("createMicCapture", () => {
    it("should throw UNSUPPORTED_ENVIRONMENT when getUserMedia is unavailable", async () => {
      const capture = createMicCapture({
        getUserMedia: undefined,
      });

      await expect(capture.start(() => {})).rejects.toMatchObject({
        name: "ScribeError",
        code: "UNSUPPORTED_ENVIRONMENT",
      });
    });

    it("should throw PERMISSION_DENIED when getUserMedia rejects with NotAllowedError", async () => {
      const capture = createMicCapture({
        getUserMedia: vi.fn(async () => {
          throw new DOMException("Permission denied", "NotAllowedError");
        }),
        audioContextFactory: () => ({}) as unknown as AudioContext,
      });

      await expect(capture.start(() => {})).rejects.toMatchObject({
        name: "ScribeError",
        code: "PERMISSION_DENIED",
      });
    });

    it("should capture audio chunks, downsample to 16 kHz, and release tracks/context on stop", async () => {
      const trackStop = vi.fn();
      const mockStream = {
        getTracks: () => [{ stop: trackStop }],
      } as unknown as MediaStream;

      const sourceDisconnect = vi.fn();
      const processorDisconnect = vi.fn();
      const handlerRef: {
        current:
          | ((event: { inputBuffer: { getChannelData: (c: number) => Float32Array } }) => void)
          | null;
      } = { current: null };

      const mockProcessor = {
        connect: vi.fn(),
        disconnect: processorDisconnect,
        set onaudioprocess(
          fn:
            | ((event: { inputBuffer: { getChannelData: (c: number) => Float32Array } }) => void)
            | null,
        ) {
          handlerRef.current = fn;
        },
        get onaudioprocess() {
          return handlerRef.current;
        },
      };

      const contextClose = vi.fn(async () => {});
      const mockAudioContext = {
        sampleRate: 32_000,
        destination: {},
        createMediaStreamSource: vi.fn(() => ({
          connect: vi.fn(),
          disconnect: sourceDisconnect,
        })),
        createScriptProcessor: vi.fn(() => mockProcessor),
        close: contextClose,
      } as unknown as AudioContext;

      const receivedChunks: Float32Array[] = [];
      const capture = createMicCapture({
        getUserMedia: vi.fn(async () => mockStream),
        audioContextFactory: () => mockAudioContext,
      });

      await capture.start((chunk) => receivedChunks.push(chunk));

      // Simulate an audio frame arriving at 32 kHz (6 samples -> 3 samples at 16 kHz)
      handlerRef.current?.({
        inputBuffer: {
          getChannelData: () => new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
        },
      });

      expect(receivedChunks).toHaveLength(1);
      expect(receivedChunks[0]!.length).toBe(3);
      expect(receivedChunks[0]![0]).toBeCloseTo(0.5, 5);

      await capture.stop();
      expect(sourceDisconnect).toHaveBeenCalledTimes(1);
      expect(processorDisconnect).toHaveBeenCalledTimes(1);
      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(contextClose).toHaveBeenCalledTimes(1);
    });

    it("should clean up media tracks if AudioContext setup fails", async () => {
      const trackStop = vi.fn();
      const mockStream = {
        getTracks: () => [{ stop: trackStop }],
      } as unknown as MediaStream;

      const capture = createMicCapture({
        getUserMedia: vi.fn(async () => mockStream),
        audioContextFactory: () => {
          throw new Error("AudioContext failed");
        },
      });

      await expect(capture.start(() => {})).rejects.toBeInstanceOf(ScribeError);
      expect(trackStop).toHaveBeenCalledTimes(1);
    });

    it("should immediately stop acquired tracks if stop() is called while getUserMedia is pending", async () => {
      const trackStop = vi.fn();
      const mockStream = {
        getTracks: () => [{ stop: trackStop }],
      } as unknown as MediaStream;

      let resolveGum!: (stream: MediaStream) => void;
      const gumPromise = new Promise<MediaStream>((resolve) => {
        resolveGum = resolve;
      });
      const audioContextFactory = vi.fn(() => ({}) as unknown as AudioContext);

      const capture = createMicCapture({
        getUserMedia: () => gumPromise,
        audioContextFactory,
      });

      const startPromise = capture.start(() => {});
      await capture.stop();
      resolveGum(mockStream);
      await startPromise;

      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(audioContextFactory).not.toHaveBeenCalled();
    });
  });
});
