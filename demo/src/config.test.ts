import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_URL,
  DEFAULT_VAD_URL,
  DEFAULT_WASM_URL,
  DEFAULT_WORKER_URL,
  createDefaultDemoConfig,
  validateDemoConfig,
} from "./config.js";

describe("demo config", () => {
  it("should expose default Telegram TinyASR WASM, .tzf.gz model, and Silero VAD URLs", () => {
    expect(DEFAULT_WASM_URL).toMatch(/^https:\/\/.+\.wasm$/);
    expect(DEFAULT_MODEL_URL).toMatch(/^https:\/\/.+\.tzf\.gz$/);
    expect(DEFAULT_VAD_URL).toMatch(/^https:\/\/.+\.onnx\.gz$/);
    expect(DEFAULT_WORKER_URL).toBe("./worker.js");
  });

  it("should create a default live configuration with caching enabled", () => {
    const config = createDefaultDemoConfig();

    expect(config).toEqual({
      mode: "live",
      wasmUrl: DEFAULT_WASM_URL,
      modelUrl: DEFAULT_MODEL_URL,
      vadUrl: DEFAULT_VAD_URL,
      workerUrl: DEFAULT_WORKER_URL,
      language: "en",
      cacheEnabled: true,
    });
  });

  it("should merge overrides when creating a demo configuration", () => {
    const config = createDefaultDemoConfig({
      mode: "mock",
      cacheEnabled: false,
      language: "en-AU",
    });

    expect(config.mode).toBe("mock");
    expect(config.cacheEnabled).toBe(false);
    expect(config.language).toBe("en-AU");
    expect(config.wasmUrl).toBe(DEFAULT_WASM_URL);
  });

  it("should pass validation for valid live URLs including relative paths", () => {
    expect(validateDemoConfig(createDefaultDemoConfig())).toBeNull();
    expect(
      validateDemoConfig(
        createDefaultDemoConfig({
          wasmUrl: "./assets/tinyasr.wasm",
          modelUrl: "/models/tinyasr-en.tzf.gz",
          workerUrl: "https://example.com/worker.js",
        }),
      ),
    ).toBeNull();
  });

  it("should skip URL validation in offline mock mode", () => {
    const config = createDefaultDemoConfig({
      mode: "mock",
      wasmUrl: "",
      modelUrl: "not-a-valid-url",
      workerUrl: "javascript:alert(1)",
    });

    expect(validateDemoConfig(config)).toBeNull();
  });

  it("should reject empty or malformed WASM URLs in live mode", () => {
    const emptyError = validateDemoConfig(createDefaultDemoConfig({ wasmUrl: "   " }));
    expect(emptyError).toContain("WASM URL");
    expect(emptyError).not.toContain("\u2014");

    const malformedError = validateDemoConfig(createDefaultDemoConfig({ wasmUrl: "not a url" }));
    expect(malformedError).toContain("WASM URL");

    const badSchemeError = validateDemoConfig(
      createDefaultDemoConfig({ wasmUrl: "javascript:alert(1)" }),
    );
    expect(badSchemeError).toContain("WASM URL");
  });

  it("should reject empty or malformed model URLs in live mode", () => {
    const emptyError = validateDemoConfig(createDefaultDemoConfig({ modelUrl: "" }));
    expect(emptyError).toContain("model URL");

    const badSchemeError = validateDemoConfig(
      createDefaultDemoConfig({ modelUrl: "ftp://example.com/model.tzf.gz" }),
    );
    expect(badSchemeError).toContain("model URL");
  });

  it("should reject malformed optional VAD and worker URLs in live mode", () => {
    const badVadError = validateDemoConfig(
      createDefaultDemoConfig({ vadUrl: "javascript:alert(1)" }),
    );
    expect(badVadError).toContain("VAD URL");

    const badWorkerError = validateDemoConfig(
      createDefaultDemoConfig({ workerUrl: "data:text/javascript,1" }),
    );
    expect(badWorkerError).toContain("worker URL");
  });
});
