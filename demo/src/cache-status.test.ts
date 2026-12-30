import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CACHE_NAME } from "../../src/core/index.js";
import {
  clearScribeCache,
  createInitialCacheState,
  createTrackedFetcher,
  inspectCacheStatus,
} from "./cache-status.js";

function createFakeCacheStorage(initialEntries: Record<string, Response> = {}): {
  storage: CacheStorage;
  deleteSpy: ReturnType<typeof vi.fn>;
} {
  const store = new Map<string, Response>(Object.entries(initialEntries));
  const fakeCache = {
    match: vi.fn(async (request: RequestInfo | URL) => {
      const key = typeof request === "string" ? request : request.toString();
      return store.get(key);
    }),
  } as unknown as Cache;

  const deleteSpy = vi.fn(async () => {
    store.clear();
    return true;
  });

  const storage = {
    open: vi.fn(async () => fakeCache),
    delete: deleteSpy,
  } as unknown as CacheStorage;

  return { storage, deleteSpy };
}

describe("cache-status", () => {
  const urls = {
    wasmUrl: "https://example.com/tinyasr.wasm",
    modelUrl: "https://example.com/tinyasr-en.tzf.gz",
  };

  it("should create an idle initial cache state", () => {
    expect(createInitialCacheState()).toEqual({ wasm: "idle", model: "idle" });
  });

  it("should report cache hits and misses accurately from CacheStorage", async () => {
    const { storage } = createFakeCacheStorage({
      [urls.wasmUrl]: new Response("wasm-bytes"),
    });

    const status = await inspectCacheStatus(urls, { cacheStorage: storage });
    expect(status).toEqual({ wasm: "hit", model: "miss" });
    expect(storage.open).toHaveBeenCalledWith(DEFAULT_CACHE_NAME);
  });

  it("should report miss for both assets when caching is disabled", async () => {
    const { storage } = createFakeCacheStorage({
      [urls.wasmUrl]: new Response("wasm-bytes"),
      [urls.modelUrl]: new Response("model-bytes"),
    });

    const status = await inspectCacheStatus(urls, {
      cacheEnabled: false,
      cacheStorage: storage,
    });
    expect(status).toEqual({ wasm: "miss", model: "miss" });
    expect(storage.open).not.toHaveBeenCalled();
  });

  it("should report unavailable when CacheStorage is missing or throws", async () => {
    const originalCaches = globalThis.caches;
    Object.defineProperty(globalThis, "caches", {
      value: undefined,
      configurable: true,
    });

    try {
      const missingStatus = await inspectCacheStatus(urls);
      expect(missingStatus).toEqual({ wasm: "unavailable", model: "unavailable" });
    } finally {
      Object.defineProperty(globalThis, "caches", {
        value: originalCaches,
        configurable: true,
      });
    }

    const throwingStorage = {
      open: vi.fn(async () => {
        throw new Error("SecurityError");
      }),
    } as unknown as CacheStorage;

    const errorStatus = await inspectCacheStatus(urls, { cacheStorage: throwingStorage });
    expect(errorStatus).toEqual({ wasm: "unavailable", model: "unavailable" });
  });

  it("should track network fetches for configured WASM and model URLs", async () => {
    const baseFetcher = vi.fn<typeof fetch>(async () => new Response("ok"));
    const onNetworkFetch = vi.fn();

    const tracked = createTrackedFetcher(baseFetcher, urls, onNetworkFetch);
    await tracked.fetcher(urls.wasmUrl);
    await tracked.fetcher(new URL(urls.modelUrl));
    await tracked.fetcher("https://example.com/other.bin");

    expect(tracked.fetchedAssets.has("wasm")).toBe(true);
    expect(tracked.fetchedAssets.has("model")).toBe(true);
    expect(onNetworkFetch).toHaveBeenCalledTimes(2);
    expect(onNetworkFetch).toHaveBeenNthCalledWith(1, "wasm");
    expect(onNetworkFetch).toHaveBeenNthCalledWith(2, "model");
  });

  it("should clear the Scribe cache bucket safely", async () => {
    const { storage, deleteSpy } = createFakeCacheStorage({
      [urls.wasmUrl]: new Response("wasm-bytes"),
    });

    const cleared = await clearScribeCache({ cacheStorage: storage });
    expect(cleared).toBe(true);
    expect(deleteSpy).toHaveBeenCalledWith(DEFAULT_CACHE_NAME);

    const failingStorage = {
      delete: vi.fn(async () => {
        throw new Error("Quota error");
      }),
    } as unknown as CacheStorage;

    expect(await clearScribeCache({ cacheStorage: failingStorage })).toBe(false);
  });
});
