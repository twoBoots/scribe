import {
  DEFAULT_CACHE_NAME,
  createScribe,
  type ScribeAudioInput,
  type ScribeContext,
  type ScribeController,
  type ScribeErrorCode,
  type ScribeOptions,
  type ScribeState,
} from "../../src/core/index.js";
import {
  createInitialAssetIndicators,
  reduceAssetIndicators,
  type AssetIndicatorUrls,
  type AssetIndicators,
} from "./asset-indicators.js";
import {
  clearScribeCache,
  createInitialCacheState,
  createTrackedFetcher,
  inspectCacheStatus,
  type AssetCacheState,
} from "./cache-status.js";
import {
  DEFAULT_WORKER_URL,
  createDefaultDemoConfig,
  validateDemoConfig,
  type DemoConfig,
} from "./config.js";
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
  assets: AssetIndicators;
  context: ScribeContext | null;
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
  setContext(context: ScribeContext | null): Promise<void>;
  reset(): void;
  clearCache(): Promise<boolean>;
  destroy(): Promise<void>;
}

export function createDemoController(deps: DemoControllerDeps = {}): DemoController {
  const createScribeFn = deps.createScribeImpl ?? createScribe;
  const cacheName = deps.cacheName ?? DEFAULT_CACHE_NAME;
  const listeners = new Set<DemoListener>();

  const getActiveAssetUrls = (activeConfig: DemoConfig): AssetIndicatorUrls => ({
    wasmUrl: activeConfig.wasmUrl.trim(),
    modelUrl: activeConfig.modelUrl.trim(),
    vadUrl: activeConfig.mode === "mock" ? undefined : activeConfig.vadUrl.trim() || undefined,
  });

  let config: DemoConfig = createDefaultDemoConfig(deps.initialConfig);
  let cacheState: AssetCacheState = createInitialCacheState();
  let assetIndicators: AssetIndicators = createInitialAssetIndicators(
    Boolean(getActiveAssetUrls(config).vadUrl),
  );
  let activeContext: ScribeContext | null = null;
  let banner: DemoBanner | null = null;
  let selectedFileName: string | null = null;
  let scribe: ScribeController;
  let unsubscribeScribe: (() => void) | null = null;
  let generation = 0;
  let destroyed = false;

  const getState = (): DemoState => ({
    config: { ...config },
    scribe: scribe.getState(),
    cache: { ...cacheState },
    assets: { ...assetIndicators },
    context: activeContext ? { ...activeContext } : null,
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

  const buildScribeInstance = (nextConfig: DemoConfig, token: number): ScribeController => {
    const urls = {
      wasmUrl: nextConfig.wasmUrl.trim(),
      modelUrl: nextConfig.modelUrl.trim(),
    };

    const onNetworkFetch = (asset: "wasm" | "model"): void => {
      if (destroyed || token !== generation) {
        return;
      }
      if (cacheState[asset] !== "unavailable") {
        cacheState = { ...cacheState, [asset]: "miss" };
        emit();
      }
    };

    const options: ScribeOptions = {
      wasmUrl: urls.wasmUrl,
      modelUrl: urls.modelUrl,
      vadUrl: nextConfig.vadUrl.trim() || undefined,
      language: nextConfig.language.trim() || undefined,
      context: activeContext ?? undefined,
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
      options.vadUrl = undefined;
    } else {
      const baseFetcher = deps.fetcher ?? globalThis.fetch?.bind(globalThis);
      if (typeof baseFetcher === "function") {
        const tracked = createTrackedFetcher(baseFetcher, urls, onNetworkFetch);
        options.fetcher = tracked.fetcher;
      }
      const trimmedWorkerUrl = nextConfig.workerUrl.trim();
      options.workerUrl = trimmedWorkerUrl.length > 0 ? trimmedWorkerUrl : DEFAULT_WORKER_URL;
    }

    const activeUrls = getActiveAssetUrls(nextConfig);
    assetIndicators = createInitialAssetIndicators(Boolean(activeUrls.vadUrl));

    const instance = createScribeFn(options);
    unsubscribeScribe = instance.subscribe((scribeState) => {
      if (destroyed || token !== generation) {
        return;
      }
      assetIndicators = reduceAssetIndicators(assetIndicators, scribeState, activeUrls);
      if (scribeState.error) {
        banner = formatScribeError(scribeState.error);
      }
      emit();
    });
    return instance;
  };

  scribe = buildScribeInstance(config, generation);

  const recreateScribe = async (token: number): Promise<boolean> => {
    const previous = scribe;
    unsubscribeScribe?.();
    unsubscribeScribe = null;
    await previous.destroy();

    if (destroyed || token !== generation) {
      return false;
    }

    scribe = buildScribeInstance(config, token);
    return true;
  };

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

  const probeCacheBeforeLoad = async (token: number): Promise<boolean> => {
    if (scribe.getState().isReady) {
      return true;
    }
    const nextCache = await inspectCacheStatus(
      { wasmUrl: config.wasmUrl.trim(), modelUrl: config.modelUrl.trim() },
      {
        cacheEnabled: config.cacheEnabled,
        cacheName,
        cacheStorage: deps.cacheStorage,
      },
    );
    if (destroyed || token !== generation) {
      return false;
    }
    cacheState = nextCache;
    emit();
    return true;
  };

  const handleActionError = (error: unknown, token: number): void => {
    if (destroyed || token !== generation) {
      return;
    }
    banner = formatScribeError(error);
    emit();
  };

  const updateConfig = async (patch: Partial<DemoConfig>): Promise<void> => {
    generation += 1;
    const token = generation;
    config = { ...config, ...patch };
    cacheState = createInitialCacheState();
    assetIndicators = createInitialAssetIndicators(Boolean(getActiveAssetUrls(config).vadUrl));
    banner = null;

    const rebuilt = await recreateScribe(token);
    if (rebuilt) {
      emit();
    }
  };

  const load = async (): Promise<void> => {
    if (!ensureValidConfig()) {
      return;
    }
    const token = generation;
    banner = null;
    emit();
    if (!(await probeCacheBeforeLoad(token))) {
      return;
    }
    try {
      await scribe.load();
    } catch (error) {
      handleActionError(error, token);
    }
  };

  const toggleRecording = async (): Promise<void> => {
    const token = generation;
    if (scribe.getState().isListening) {
      try {
        await scribe.stop();
        if (!destroyed && token === generation) {
          banner = null;
          emit();
        }
      } catch (error) {
        handleActionError(error, token);
      }
      return;
    }

    if (!ensureValidConfig()) {
      return;
    }
    banner = null;
    emit();
    if (!(await probeCacheBeforeLoad(token))) {
      return;
    }
    try {
      await scribe.start();
    } catch (error) {
      handleActionError(error, token);
    }
  };

  const transcribeFile = async (file: ScribeAudioInput, fileName?: string): Promise<void> => {
    if (!ensureValidConfig()) {
      return;
    }
    const token = generation;
    selectedFileName = fileName ?? null;
    banner = null;
    emit();
    if (!(await probeCacheBeforeLoad(token))) {
      return;
    }
    try {
      await scribe.transcribe(file);
    } catch (error) {
      handleActionError(error, token);
    }
  };

  const setContext = async (context: ScribeContext | null): Promise<void> => {
    const token = generation;
    activeContext = context ? { ...context } : null;
    try {
      await scribe.setContext(activeContext);
      if (!destroyed && token === generation) {
        emit();
      }
    } catch (error) {
      handleActionError(error, token);
    }
  };

  const reset = (): void => {
    banner = null;
    selectedFileName = null;
    scribe.reset();
    emit();
  };

  const clearCache = async (): Promise<boolean> => {
    generation += 1;
    const token = generation;
    const deleted = await clearScribeCache({
      cacheName,
      cacheStorage: deps.cacheStorage,
    });
    if (destroyed || token !== generation) {
      return deleted;
    }
    cacheState = createInitialCacheState();
    assetIndicators = createInitialAssetIndicators(Boolean(getActiveAssetUrls(config).vadUrl));
    banner = null;
    const rebuilt = await recreateScribe(token);
    if (rebuilt) {
      emit();
    }
    return deleted;
  };

  const destroy = async (): Promise<void> => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    generation += 1;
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
    setContext,
    reset,
    clearCache,
    destroy,
  };
}
