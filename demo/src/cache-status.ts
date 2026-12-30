import { DEFAULT_CACHE_NAME } from "../../src/core/index.js";
import type { CacheIndicator } from "./messages.js";

export type { CacheIndicator };

export interface AssetCacheState {
  wasm: CacheIndicator;
  model: CacheIndicator;
}

export interface AssetUrlPair {
  wasmUrl: string;
  modelUrl: string;
}

export interface InspectCacheOptions {
  cacheEnabled?: boolean;
  cacheName?: string;
  cacheStorage?: CacheStorage;
}

export interface ClearCacheOptions {
  cacheName?: string;
  cacheStorage?: CacheStorage;
}

export interface TrackedFetcher {
  fetcher: typeof fetch;
  fetchedAssets: Set<"wasm" | "model">;
}

function resolveCacheStorage(override?: CacheStorage): CacheStorage | undefined {
  if (override) {
    return override;
  }
  return typeof globalThis.caches !== "undefined" ? globalThis.caches : undefined;
}

function extractRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

export function createInitialCacheState(): AssetCacheState {
  return { wasm: "idle", model: "idle" };
}

export async function inspectCacheStatus(
  urls: AssetUrlPair,
  options: InspectCacheOptions = {},
): Promise<AssetCacheState> {
  const { cacheEnabled = true, cacheName = DEFAULT_CACHE_NAME, cacheStorage } = options;

  if (!cacheEnabled) {
    return { wasm: "miss", model: "miss" };
  }

  const storage = resolveCacheStorage(cacheStorage);
  if (!storage) {
    return { wasm: "unavailable", model: "unavailable" };
  }

  try {
    const cache = await storage.open(cacheName);
    const [wasmMatch, modelMatch] = await Promise.all([
      cache.match(urls.wasmUrl),
      cache.match(urls.modelUrl),
    ]);

    return {
      wasm: wasmMatch ? "hit" : "miss",
      model: modelMatch ? "hit" : "miss",
    };
  } catch {
    return { wasm: "unavailable", model: "unavailable" };
  }
}

export function createTrackedFetcher(
  baseFetcher: typeof fetch,
  urls: AssetUrlPair,
  onNetworkFetch?: (asset: "wasm" | "model") => void,
): TrackedFetcher {
  const fetchedAssets = new Set<"wasm" | "model">();

  const fetcher: typeof fetch = async (input, init) => {
    const requestedUrl = extractRequestUrl(input);
    if (requestedUrl === urls.wasmUrl) {
      fetchedAssets.add("wasm");
      onNetworkFetch?.("wasm");
    } else if (requestedUrl === urls.modelUrl) {
      fetchedAssets.add("model");
      onNetworkFetch?.("model");
    }
    return baseFetcher(input, init);
  };

  return { fetcher, fetchedAssets };
}

export async function clearScribeCache(options: ClearCacheOptions = {}): Promise<boolean> {
  const { cacheName = DEFAULT_CACHE_NAME, cacheStorage } = options;
  const storage = resolveCacheStorage(cacheStorage);
  if (!storage) {
    return false;
  }

  try {
    return await storage.delete(cacheName);
  } catch {
    return false;
  }
}
