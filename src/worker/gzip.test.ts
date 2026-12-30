import { afterEach, describe, expect, it, vi } from "vitest";
import { isGzipBuffer, maybeDecompressGzip } from "./gzip.js";

async function compressGzip(data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

describe("gzip helper", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("isGzipBuffer", () => {
    it("should return true for buffers starting with gzip magic bytes 0x1f 0x8b", () => {
      const buf = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]).buffer;
      expect(isGzipBuffer(buf)).toBe(true);
    });

    it("should return false for buffers shorter than 2 bytes", () => {
      expect(isGzipBuffer(new ArrayBuffer(0))).toBe(false);
      expect(isGzipBuffer(new Uint8Array([0x1f]).buffer)).toBe(false);
    });

    it("should return false for non-gzip buffers", () => {
      const buf = new Uint8Array([0x00, 0x61, 0x73, 0x6d]).buffer;
      expect(isGzipBuffer(buf)).toBe(false);
    });
  });

  describe("maybeDecompressGzip", () => {
    it("should pass through uncompressed buffers unchanged without invoking DecompressionStream", async () => {
      vi.stubGlobal("DecompressionStream", undefined);
      const raw = new TextEncoder().encode("raw-model-payload").buffer;
      const result = await maybeDecompressGzip(raw);
      expect(result).toBe(raw);
    });

    it("should decompress valid gzip buffers using DecompressionStream('gzip')", async () => {
      const payload = new TextEncoder().encode("tinyasr-model-weights-".repeat(256));
      const gzipped = await compressGzip(payload);

      expect(isGzipBuffer(gzipped)).toBe(true);
      const decompressed = await maybeDecompressGzip(gzipped);
      expect(new Uint8Array(decompressed)).toEqual(payload);
    });

    it("should delegate gzip buffers to an injected custom decompressor", async () => {
      const fakeGzip = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]).buffer;
      const expected = new Uint8Array([1, 2, 3, 4]).buffer;
      const decompressor = vi.fn(async () => expected);

      const result = await maybeDecompressGzip(fakeGzip, { decompressor });
      expect(decompressor).toHaveBeenCalledWith(fakeGzip);
      expect(result).toBe(expected);
    });

    it("should throw a descriptive error when DecompressionStream is unavailable", async () => {
      vi.stubGlobal("DecompressionStream", undefined);
      const fakeGzip = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]).buffer;

      await expect(maybeDecompressGzip(fakeGzip)).rejects.toThrow(/DecompressionStream\('gzip'\)/);
    });

    it("should throw a descriptive error when gzip payload is malformed or truncated", async () => {
      const corruptGzip = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xfe, 0xfd]).buffer;

      await expect(maybeDecompressGzip(corruptGzip)).rejects.toThrow(
        /Failed to decompress gzip asset/,
      );
    });
  });
});
