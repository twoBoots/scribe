import {
  DEFAULT_CACHE_NAME,
  createScribe,
  type ScribeAudioInput,
  type ScribeController,
  type ScribeErrorCode,
  type ScribeOptions,
  type ScribeState,
} from "../../src/core/index.js";
import {
  clearScribeCache,
  createInitialCacheState,
  createTrackedFetcher,
  inspectCacheStatus,
  type AssetCacheState,
} from "./cache-status.js";
import { createDefaultDemoConfig, validateDemoConfig, type DemoConfig } from "./config.js";
import { formatScribeError } from "./messages.js";
import { createMockScribeHarness, type MockHarnessOptions } from "./mock-runtime.js";

export interface DemoBanner {
  title: string;
  detail: string;
  code: ScribeErrorCode | "UNKNOWN" | "CONFIG_INVALID";
}

export interface DemoState {
  config: DemoConfig;
  scribe: ScribeState;
  cache: AssetCacheState;
  banner: DemoBanner | null;
  selectedFileName: string | null;
}

export type DemoListener = (state: DemoState) => void;

export interface DemoControllerDeps {
  initialConfig?: Partial<DemoConfig>;
  cacheStorage?: CacheStorage;
  cacheName?: string;
  fetcher?: typeof fetch;
  mockOptions?: MockHarnessOptions;
  createScribeImpl?: typeof createScribe;
}

export interface DemoController {
  getState(): DemoState;
  subscribe(listener: DemoListener): () => void;
  updateConfig(patch: Partial<DemoConfig>): Promise<void>;
  load(): Promise<void>;
  toggleRecording(): Promise<void>;
  transcribeFile(file: ScribeAudioInput, fileName?: string): Promise<void>;
  reset(): void;
  clearCache(): Promise<boolean>;
  destroy(): Promise<void>;
}

export function createDemoController(deps: DemoControllerDeps = {}): DemoController {
  const createScribeFn = deps.createScribeImpl ?? createScribe;
  const cacheName = deps.cacheName ?? DEFAULT_CACHE_NAME;
  const listeners = new Set<DemoListener>();

  let config: DemoConfig = createDefaultDemoConfig(deps.initialConfig);
  let cacheState: AssetCacheState = createInitialCacheState();
  let banner: DemoBanner | null = null;
  let selectedFileName: string | null = null;
  let scribe: ScribeController;
  let unsubscribeScribe: (() => void) | null = null;
  let destroyed = false;

  const getState = (): DemoState => ({
    config: { ...config },
    scribe: scribe.getState(),
    cache: { ...cacheState },
    banner: banner ? { ...banner } : null,
    selectedFileName,
  });

  const emit = (): void => {
    if (destroyed) {
      return;
    }
    const snapshot = getState();
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const buildScribeInstance = (nextConfig: DemoConfig): ScribeController => {
    const urls = {
      wasmUrl: nextConfig.wasmUrl.trim(),
      modelUrl: nextConfig.modelUrl.trim(),
    };

    const onNetworkFetch = (asset: "wasm" | "model"): void => {
      if (cacheState[asset] !== "unavailable") {
        cacheState = { ...cacheState, [asset]: "miss" };
        emit();
      }
    };

    const options: ScribeOptions = {
      wasmUrl: urls.wasmUrl,
      modelUrl: urls.modelUrl,
      language: nextConfig.language.trim() || undefined,
      cache: nextConfig.cacheEnabled,
      cacheName,
    };

    if (nextConfig.mode === "mock") {
      const mockHarness = createMockScribeHarness(deps.mockOptions);
      const tracked = createTrackedFetcher(mockHarness.fetcher, urls, onNetworkFetch);
      options.fetcher = tracked.fetcher;
      options.runtimeFactory = mockHarness.runtimeFactory;
      options.micCaptureFactory = mockHarness.micCaptureFactory;
      options.audioDecoder = mockHarness.audioDecoder;
    } else {
      const baseFetcher = deps.fetcher ?? globalThis.fetch?.bind(globalThis);
      if (typeof baseFetcher === "function") {
        const tracked = createTrackedFetcher(baseFetcher, urls, onNetworkFetch);
        options.fetcher = tracked.fetcher;
      }
      const trimmedWorkerUrl = nextConfig.workerUrl.trim();
      if (trimmedWorkerUrl.length > 0) {
        options.workerUrl = trimmedWorkerUrl;
      }
    }

    const instance = createScribeFn(options);
    unsubscribeScribe = instance.subscribe((scribeState) => {
      if (scribeState.error) {
        banner = formatScribeError(scribeState.error);
      }
      emit();
    });
    return instance;
  };

  scribe = buildScribeInstance(config);

  const ensureValidConfig = (): boolean => {
    const validationError = validateDemoConfig(config);
    if (validationError) {
      banner = {
        code: "CONFIG_INVALID",
        title: "Invalid configuration",
        detail: validationError,
      };
      emit();
      return false;
    }
    return true;
  };

  const probeCacheBeforeLoad = async (): Promise<void> => {
    if (scribe.getState().isReady) {
      return;
    }
    cacheState = await inspectCacheStatus(
      { wasmUrl: config.wasmUrl.trim(), modelUrl: config.modelUrl.trim() },
      {
        cacheEnabled: config.cacheEnabled,
        cacheName,
        cacheStorage: deps.cacheStorage,
      },
    );
    emit();
  };

  const handleActionError = (error: unknown): void => {
    banner = formatScribeError(error);
    emit();
  };

  const updateConfig = async (patch: Partial<DemoConfig>): Promise<void> => {
    const nextConfig: DemoConfig = { ...config, ...patch };
    config = nextConfig;
    cacheState = createInitialCacheState();
    banner = null;

    unsubscribeScribe?.();
    unsubscribeScribe = null;
    await scribe.destroy();

    if (destroyed) {
      return;
    }

    scribe = buildScribeInstance(config);
    emit();
  };

  const load = async (): Promise<void> => {
    if (!ensureValidConfig()) {
      return;
    }
    banner = null;
    emit();
    await probeCacheBeforeLoad();
    try {
      await scribe.load();
    } catch (error) {
      handleActionError(error);
    }
  };

  const toggleRecording = async (): Promise<void> => {
    if (scribe.getState().isListening) {
      try {
        await scribe.stop();
        banner = null;
        emit();
      } catch (error) {
        handleActionError(error);
      }
      return;
    }

    if (!ensureValidConfig()) {
      return;
    }
    banner = null;
    emit();
    await probeCacheBeforeLoad();
    try {
      await scribe.start();
    } catch (error) {
      handleActionError(error);
    }
  };

  const transcribeFile = async (file: ScribeAudioInput, fileName?: string): Promise<void> => {
    if (!ensureValidConfig()) {
      return;
    }
    selectedFileName = fileName ?? null;
    banner = null;
    emit();
    await probeCacheBeforeLoad();
    try {
      await scribe.transcribe(file);
    } catch (error) {
      handleActionError(error);
    }
  };

  const reset = (): void => {
    banner = null;
    selectedFileName = null;
    scribe.reset();
    emit();
  };

  const clearCache = async (): Promise<boolean> => {
    const deleted = await clearScribeCache({
      cacheName,
      cacheStorage: deps.cacheStorage,
    });
    cacheState = createInitialCacheState();
    banner = null;
    emit();
    return deleted;
  };

  const destroy = async (): Promise<void> => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    unsubscribeScribe?.();
    unsubscribeScribe = null;
    listeners.clear();
    await scribe.destroy();
  };

  return {
    getState,
    subscribe(listener: DemoListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    updateConfig,
    load,
    toggleRecording,
    transcribeFile,
    reset,
    clearCache,
    destroy,
  };
}
