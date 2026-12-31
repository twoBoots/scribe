import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    main: "src/main.ts",
    worker: "../src/worker/index.ts",
  },
  outDir: "dist",
  format: ["esm"],
  platform: "browser",
  target: "es2022",
  clean: true,
  sourcemap: true,
  dts: false,
  copy: ["index.html", "styles.css"],
  outExtensions: () => ({ js: ".js" }),
});
