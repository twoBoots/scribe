import { describe, expect, it } from "vitest";
import demoBuildConfig from "../tsdown.config.js";

describe("demo static build config", () => {
  it("should target browser ESM output with .js extension and static HTML/CSS copy", () => {
    const config = Array.isArray(demoBuildConfig) ? demoBuildConfig[0] : demoBuildConfig;
    expect(config).toBeDefined();
    expect(config?.entry).toEqual({ main: "src/main.ts", worker: "../src/worker/index.ts" });
    expect(config?.outDir).toBe("dist");
    expect(config?.format).toEqual(["esm"]);
    expect(config?.platform).toBe("browser");
    expect(config?.dts).toBe(false);
    expect(config?.copy).toEqual(["index.html", "styles.css"]);
  });
});
