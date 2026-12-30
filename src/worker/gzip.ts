const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;

export interface GzipDecompressOptions {
  decompressor?: (buffer: ArrayBuffer) => Promise<ArrayBuffer>;
}

export function isGzipBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 2) {
    return false;
  }
  const header = new Uint8Array(buffer, 0, 2);
  return header[0] === GZIP_MAGIC_0 && header[1] === GZIP_MAGIC_1;
}

export async function maybeDecompressGzip(
  buffer: ArrayBuffer,
  options: GzipDecompressOptions = {},
): Promise<ArrayBuffer> {
  if (!isGzipBuffer(buffer)) {
    return buffer;
  }

  if (options.decompressor) {
    return options.decompressor(buffer);
  }

  if (typeof globalThis.DecompressionStream !== "function") {
    throw new Error(
      "DecompressionStream('gzip') is not supported in this runtime. Provide a pre-decompressed asset or a custom decompressor.",
    );
  }

  try {
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(buffer));
        controller.close();
      },
    });
    const stream = source.pipeThrough(
      new globalThis.DecompressionStream("gzip") as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >,
    );
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let totalLength = 0;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
      totalLength += value.byteLength;
    }

    const output = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output.buffer;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to decompress gzip asset: ${detail}`, { cause: error });
  }
}
