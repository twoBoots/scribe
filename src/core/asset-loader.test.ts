import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CACHE_NAME, loadAsset, loadScribeAssets } from "./asset-loader.js";
import { ScribeError } from "./errors.js";
import type { DownloadProgress } from "./types.js";

function createMockCacheStorage() {
  const store = new Map<string, Response>();
  const cache: Pick<Cache, "match" | "put"> = {
    match: vi.fn(async (request: RequestInfo | URL) => {
      const key = typeof request === "string" ? request : request.toString();
      const found = store.get(key);
      return found ? found.clone() : undefined;
    }),
    put: vi.fn(async (request: RequestInfo | URL, response: Response) => {
      const key = typeof request === "string" ? request : request.toString();
      store.set(key, response.clone());
    }),
  };

  const cacheStorage = {
    open: vi.fn(async () => cache as Cache),
  } as unknown as CacheStorage;

  return { store, cache, cacheStorage };
}

function createStreamingResponse(chunks: Uint8Array[], contentLength?: number): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });

  const headers = new Headers();
  if (contentLength !== undefined) {
    headers.set("content-length", String(contentLength));
  }

  return new Response(stream, { status: 200, headers });
}

describe("asset-loader", () => {
  it("should fetch asset, emit streaming progress, and store response in Cache API on miss", async () => {
    const { cache, cacheStorage } = createMockCacheStorage();
    const chunkA = new Uint8Array([1, 2, 3, 4]);
    const chunkB = new Uint8Array([5, 6]);
    const fetcher = vi.fn(async () => createStreamingResponse([chunkA, chunkB], 6));
    const progressEvents: DownloadProgress[] = [];

    const buffer = await loadAsset("https://cdn.example.com/tinyasr.wasm", "wasm", {
      fetcher,
      cacheStorage,
      onProgress: (p) => progressEvents.push(p),
    });

    expect(new Uint8Array(buffer)).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cacheStorage.open).toHaveBeenCalledWith(DEFAULT_CACHE_NAME);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(progressEvents).toEqual([
      { asset: "wasm", loaded: 4, total: 6, ratio: 4 / 6 },
      { asset: "wasm", loaded: 6, total: 6, ratio: 1 },
    ]);
  });

  it("should serve cached asset without calling fetch on Cache API hit", async () => {
    const { cacheStorage } = createMockCacheStorage();
    const fetcher = vi.fn(async () => new Response(new Uint8Array([9, 8, 7]), { status: 200 }));

    await loadAsset("https://cdn.example.com/model.tzf.gz", "model", {
      fetcher,
      cacheStorage,
    });

    const progressEvents: DownloadProgress[] = [];
    const cachedBuffer = await loadAsset("https://cdn.example.com/model.tzf.gz", "model", {
      fetcher,
      cacheStorage,
      onProgress: (p) => progressEvents.push(p),
    });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(cachedBuffer)).toEqual(new Uint8Array([9, 8, 7]));
    expect(progressEvents).toEqual([{ asset: "model", loaded: 3, total: 3, ratio: 1 }]);
  });

  it("should fall back transparently to uncached fetch when Cache API is unavailable or throws", async () => {
    const brokenCacheStorage = {
      open: vi.fn(async () => {
        throw new Error("SecurityError: CacheStorage disabled");
      }),
    } as unknown as CacheStorage;
    const fetcher = vi.fn(async () => new Response(new Uint8Array([42]), { status: 200 }));

    const buffer = await loadAsset("https://cdn.example.com/tinyasr.wasm", "wasm", {
      fetcher,
      cacheStorage: brokenCacheStorage,
    });

    expect(new Uint8Array(buffer)).toEqual(new Uint8Array([42]));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("should skip Cache API when cache is explicitly disabled", async () => {
    const { cacheStorage } = createMockCacheStorage();
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2]), { status: 200 }));

    await loadAsset("https://cdn.example.com/model.tzf.gz", "model", {
      cache: false,
      fetcher,
      cacheStorage,
    });

    expect(cacheStorage.open).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("should throw ScribeError(ASSET_LOAD_FAILED) on non-OK HTTP status or network error", async () => {
    const notFoundFetcher = vi.fn(async () => new Response("Not Found", { status: 404 }));
    await expect(
      loadAsset("https://cdn.example.com/missing.wasm", "wasm", {
        cache: false,
        fetcher: notFoundFetcher,
      }),
    ).rejects.toMatchObject({
      name: "ScribeError",
      code: "ASSET_LOAD_FAILED",
    });

    const networkFetcher = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(
      loadAsset("https://cdn.example.com/offline.wasm", "wasm", {
        cache: false,
        fetcher: networkFetcher,
      }),
    ).rejects.toBeInstanceOf(ScribeError);
  });

  it("should propagate AbortError when AbortSignal is aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      return new Response(new Uint8Array([1]), { status: 200 });
    });

    await expect(
      loadAsset("https://cdn.example.com/model.tzf.gz", "model", {
        cache: false,
        fetcher,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
  });

  it("should load wasm, model, and optional vad assets via loadScribeAssets", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith(".wasm")) return new Response(new Uint8Array([1]), { status: 200 });
      if (url.endsWith(".tzf.gz")) return new Response(new Uint8Array([2, 3]), { status: 200 });
      return new Response(new Uint8Array([4, 5, 6]), { status: 200 });
    });

    const assets = await loadScribeAssets({
      wasmUrl: "https://cdn.example.com/tinyasr.wasm",
      modelUrl: "https://cdn.example.com/en.tzf.gz",
      vadUrl: "https://cdn.example.com/silero_vad.onnx",
      cache: false,
      fetcher,
    });

    expect(new Uint8Array(assets.wasm)).toEqual(new Uint8Array([1]));
    expect(new Uint8Array(assets.model)).toEqual(new Uint8Array([2, 3]));
    expect(new Uint8Array(assets.vad!)).toEqual(new Uint8Array([4, 5, 6]));
  });

  it("should emit streaming progress before writing to Cache API", async () => {
    const events: string[] = [];
    const cache: Pick<Cache, "match" | "put"> = {
      match: vi.fn(async () => undefined),
      put: vi.fn(async () => {
        events.push("cache.put");
      }),
    };
    const cacheStorage = { open: vi.fn(async () => cache as Cache) } as unknown as CacheStorage;
    const fetcher = vi.fn(async () =>
      createStreamingResponse([new Uint8Array([1, 2]), new Uint8Array([3, 4])], 4),
    );

    await loadAsset("https://cdn.example.com/model.tzf.gz", "model", {
      fetcher,
      cacheStorage,
      onProgress: (p) => events.push(`progress:${p.loaded}`),
    });

    expect(events).toEqual(["progress:2", "progress:4", "cache.put"]);
  });
});
