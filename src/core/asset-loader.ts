import { createAssetLoadError } from "./errors.js";
import type { AssetKind, DownloadProgress, LoadedScribeAssets } from "./types.js";

export const DEFAULT_CACHE_NAME = "scribe-tinyasr-v1";

export interface LoadAssetOptions {
  cache?: boolean;
  cacheName?: string;
  cacheStorage?: CacheStorage;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
}

export interface LoadScribeAssetsOptions extends LoadAssetOptions {
  wasmUrl: string;
  modelUrl: string;
  vadUrl?: string;
}

function getCacheStorage(override?: CacheStorage): CacheStorage | undefined {
  if (override) {
    return override;
  }
  return typeof globalThis.caches !== "undefined" ? globalThis.caches : undefined;
}

async function openCacheSafely(
  cacheStorage: CacheStorage | undefined,
  cacheName: string,
): Promise<Cache | null> {
  if (!cacheStorage) {
    return null;
  }
  try {
    return await cacheStorage.open(cacheName);
  } catch {
    return null;
  }
}

async function readResponseWithProgress(
  response: Response,
  asset: AssetKind,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<ArrayBuffer> {
  const contentLengthHeader = response.headers.get("content-length");
  const parsedLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : Number.NaN;
  const total = Number.isFinite(parsedLength) && parsedLength > 0 ? parsedLength : null;

  if (!response.body || !onProgress) {
    const buffer = await response.arrayBuffer();
    if (onProgress) {
      const size = buffer.byteLength;
      onProgress({
        asset,
        loaded: size,
        total: total ?? size,
        ratio: 1,
      });
    }
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onProgress({
          asset,
          loaded,
          total,
          ratio: total !== null ? Math.min(1, loaded / total) : null,
        });
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (loaded === 0) {
    onProgress({
      asset,
      loaded: 0,
      total: total ?? 0,
      ratio: 1,
    });
  }

  const combined = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return combined.buffer;
}

export async function loadAsset(
  url: string,
  asset: AssetKind,
  options: LoadAssetOptions = {},
): Promise<ArrayBuffer> {
  const {
    cache = true,
    cacheName = DEFAULT_CACHE_NAME,
    cacheStorage,
    fetcher = globalThis.fetch,
    signal,
    onProgress,
  } = options;

  signal?.throwIfAborted();

  const activeCache = cache
    ? await openCacheSafely(getCacheStorage(cacheStorage), cacheName)
    : null;

  if (activeCache) {
    try {
      const cached = await activeCache.match(url);
      if (cached) {
        const buffer = await cached.arrayBuffer();
        const size = buffer.byteLength;
        onProgress?.({ asset, loaded: size, total: size, ratio: 1 });
        return buffer;
      }
    } catch {
      // Fall through to network fetch if cache lookup fails.
    }
  }

  if (typeof fetcher !== "function") {
    throw createAssetLoadError(url, new Error("Fetch API is unavailable in this environment."));
  }

  let response: Response;
  try {
    response = await fetcher(url, signal ? { signal } : undefined);
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    throw createAssetLoadError(url, error);
  }

  if (!response.ok) {
    throw createAssetLoadError(url, new Error(`HTTP ${response.status} ${response.statusText}`));
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await readResponseWithProgress(response, asset, onProgress);
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    throw createAssetLoadError(url, error);
  }

  if (activeCache && !signal?.aborted) {
    try {
      const cacheable = new Response(buffer.slice(0), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
      await activeCache.put(url, cacheable);
    } catch {
      // Ignore cache write errors (e.g. quota exceeded) and still return fetched asset.
    }
  }

  return buffer;
}

export async function loadScribeAssets(
  options: LoadScribeAssetsOptions,
): Promise<LoadedScribeAssets> {
  const { wasmUrl, modelUrl, vadUrl, ...assetOptions } = options;

  const wasm = await loadAsset(wasmUrl, "wasm", assetOptions);
  const model = await loadAsset(modelUrl, "model", assetOptions);
  const vad = vadUrl ? await loadAsset(vadUrl, "vad", assetOptions) : undefined;

  return vad ? { wasm, model, vad } : { wasm, model };
}
