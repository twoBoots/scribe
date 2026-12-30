import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DOCS_DIR,
  extractMarkdownLinks,
  findEmDashes,
  findKillListMatches,
  findUsSpellingMatches,
  listMarkdownFiles,
  readDocFile,
  resolveInternalDocTarget,
} from "./docs-validation.js";

const REPO_ROOT = resolve(process.cwd());

const REQUIRED_ROUTES = [
  "/guide/getting-started",
  "/api/core",
  "/guide/assets-and-caching",
  "/guides/vue",
  "/guides/react",
  "/guides/svelte",
  "/reference/errors",
  "/demo",
] as const;

describe("docs validation helpers", () => {
  it("should detect em-dashes with line numbers", () => {
    expect(findEmDashes("Clean line\nBad \u2014 line")).toEqual([2]);
    expect(findEmDashes("Standard - hyphen")).toEqual([]);
  });

  it("should detect kill-list marketing phrases in prose and ignore code blocks", () => {
    expect(findKillListMatches("This provides a seamless experience.")).toEqual(["seamless"]);
    expect(findKillListMatches("```ts\nconst seamless = true;\n```")).toEqual([]);
  });

  it("should detect US -ize spellings in prose while allowing code identifiers", () => {
    expect(findUsSpellingMatches("This will initialize and optimize audio behavior.")).toEqual([
      "initialize",
      "optimize",
      "behavior",
    ]);
    expect(findUsSpellingMatches("Call `initialize()` to initialise audio behaviour.")).toEqual([]);
  });

  it("should extract non-image Markdown links", () => {
    expect(extractMarkdownLinks("See [Core API](/api/core) and ![logo](/logo.png).")).toEqual([
      "/api/core",
    ]);
  });
});

describe("package.json docs scripts", () => {
  it("should define docs:dev, docs:build, and docs:preview scripts", () => {
    const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.["docs:dev"]).toBe("vitepress dev docs");
    expect(pkg.scripts?.["docs:build"]).toBe("vitepress build docs");
    expect(pkg.scripts?.["docs:preview"]).toBe("vitepress preview docs");
  });
});

describe("VitePress configuration", () => {
  it("should configure base '/scribe/', strict dead-link checking, and required navigation links", async () => {
    const mod = (await import("../.vitepress/config.js")) as {
      default: {
        base?: string;
        ignoreDeadLinks?: boolean;
        themeConfig?: {
          nav?: Array<{ link?: string }>;
          sidebar?: Array<{ items?: Array<{ link?: string }> }>;
        };
      };
    };
    const config = mod.default;

    expect(config.base).toBe("/scribe/");
    expect(config.ignoreDeadLinks).toBe(false);

    const sidebarLinks = (config.themeConfig?.sidebar ?? []).flatMap((group) =>
      (group.items ?? []).map((item) => item.link),
    );
    const navLinks = (config.themeConfig?.nav ?? []).map((item) => item.link);
    const allLinks = new Set([...sidebarLinks, ...navLinks]);

    for (const route of REQUIRED_ROUTES) {
      expect(allLinks.has(route), `Expected VitePress nav/sidebar to include ${route}`).toBe(true);
    }
  });
});

describe("Markdown voice, spelling, and link integrity", () => {
  it("should enforce zero em-dashes, zero kill-list phrases, Australian English, and valid internal links across all docs/**/*.md", () => {
    const files = listMarkdownFiles(DOCS_DIR);
    expect(files.length).toBeGreaterThan(0);
    for (const filePath of files) {
      const content = readFileSync(filePath, "utf8");
      const rel = relative(REPO_ROOT, filePath);

      expect(findEmDashes(content), `Em-dash found in ${rel}`).toEqual([]);
      expect(findKillListMatches(content), `Kill-list phrase found in ${rel}`).toEqual([]);
      expect(findUsSpellingMatches(content), `US spelling found in ${rel}`).toEqual([]);

      for (const link of extractMarkdownLinks(content)) {
        expect(
          resolveInternalDocTarget(filePath, link, DOCS_DIR),
          `Broken internal link "${link}" in ${rel}`,
        ).toBe(true);
      }
    }
  });
});

describe("Landing, Getting Started, and Core API pages", () => {
  it("should provide docs/index.md with VitePress home layout and navigation actions", () => {
    expect(existsSync(resolve(DOCS_DIR, "index.md"))).toBe(true);
    const content = readDocFile("index.md");
    expect(content).toContain("layout: home");
    expect(content).toContain("/guide/getting-started");
    expect(content).toContain("/api/core");
    expect(content).toContain("/demo");
  });

  it("should provide docs/guide/getting-started.md with install commands, browser requirements, and TypeScript example", () => {
    expect(existsSync(resolve(DOCS_DIR, "guide/getting-started.md"))).toBe(true);
    const content = readDocFile("guide/getting-started.md");
    expect(content).toContain("npm install @twoBoots/scribe");
    expect(content).toContain("Browser Requirements");
    expect(content).toContain("```ts");
    expect(content).toContain("createScribe");
  });

  it("should document all core types and controller methods in docs/api/core.md", () => {
    expect(existsSync(resolve(DOCS_DIR, "api/core.md"))).toBe(true);
    const content = readDocFile("api/core.md");
    const requiredSymbols = [
      "createScribe",
      "ScribeOptions",
      "ScribeState",
      "ScribeStatus",
      "DownloadProgress",
      "TranscriptSegment",
      "TranscriptionResult",
      "getState",
      "subscribe",
      "load",
      "start",
      "stop",
      "transcribe",
      "reset",
      "destroy",
    ];
    for (const symbol of requiredSymbols) {
      expect(content, `Expected docs/api/core.md to document ${symbol}`).toContain(symbol);
    }
    expect(content).toContain("```ts");
  });
});

describe("TinyASR Assets & Caching guide and Error reference", () => {
  it("should document asset URLs, CORS/COOP/COEP, Cache API options, fallback, and progress in docs/guide/assets-and-caching.md", () => {
    expect(existsSync(resolve(DOCS_DIR, "guide/assets-and-caching.md"))).toBe(true);
    const content = readDocFile("guide/assets-and-caching.md");
    const requiredTokens = [
      "wasmUrl",
      "modelUrl",
      "vadUrl",
      "workerUrl",
      "cache",
      "cacheName",
      "scribe-tinyasr-v1",
      "CORS",
      "Cross-Origin-Opener-Policy",
      "Cross-Origin-Embedder-Policy",
      "Content-Length",
      "DownloadProgress",
    ];
    for (const token of requiredTokens) {
      expect(content, `Expected assets-and-caching.md to mention ${token}`).toContain(token);
    }
  });

  it("should document ScribeError, isScribeError, and all 6 ScribeErrorCode values in docs/reference/errors.md", () => {
    expect(existsSync(resolve(DOCS_DIR, "reference/errors.md"))).toBe(true);
    const content = readDocFile("reference/errors.md");
    const requiredErrorTokens = [
      "ScribeError",
      "isScribeError",
      "UNSUPPORTED_ENVIRONMENT",
      "PERMISSION_DENIED",
      "ASSET_LOAD_FAILED",
      "ENGINE_INIT_FAILED",
      "TRANSCRIPTION_FAILED",
      "INVALID_STATE",
    ];
    for (const token of requiredErrorTokens) {
      expect(content, `Expected reference/errors.md to document ${token}`).toContain(token);
    }
  });
});

describe("Framework Guides (Vue, React, Svelte)", () => {
  const frameworks = [
    { name: "Vue", file: "guides/vue.md", pkg: "@twoBoots/scribe/vue", fence: "```vue" },
    { name: "React", file: "guides/react.md", pkg: "@twoBoots/scribe/react", fence: "```tsx" },
    { name: "Svelte", file: "guides/svelte.md", pkg: "@twoBoots/scribe/svelte", fence: "```svelte" },
  ] as const;

  for (const fw of frameworks) {
    it(`should provide copy-pasteable TypeScript useScribe guide for ${fw.name}`, () => {
      expect(existsSync(resolve(DOCS_DIR, fw.file))).toBe(true);
      const content = readDocFile(fw.file);
      expect(content).toContain(fw.pkg);
      expect(content).toContain("useScribe");
      expect(content).toContain(fw.fence);
      expect(content).toContain("status");
      expect(content).toContain("isListening");
      expect(content).toContain("partialTranscript");
      expect(content).toContain("transcript");
      expect(content).toContain("error");
      expect(content).toContain("destroy");
    });
  }
});

describe("GitHub Pages deployment workflow", () => {
  it("should define triggers, Pages permissions, build steps, artifact path, and PR deploy gating in .github/workflows/docs.yml", () => {
    const workflowPath = resolve(REPO_ROOT, ".github/workflows/docs.yml");
    expect(existsSync(workflowPath)).toBe(true);
    const yaml = readFileSync(workflowPath, "utf8");

    expect(yaml).toContain("push:");
    expect(yaml).toContain("branches: [main]");
    expect(yaml).toContain("pull_request:");
    expect(yaml).toContain('"src/**"');
    expect(yaml).toContain("workflow_dispatch:");
    expect(yaml).toContain("contents: read");
    expect(yaml).toContain("pages: write");
    expect(yaml).toContain("id-token: write");
    expect(yaml).toContain("group: pages");
    expect(yaml).toContain("cancel-in-progress: false");
    expect(yaml).toContain("npm ci");
    expect(yaml).toContain("npm run build");
    expect(yaml).toContain("npm run docs:build");
    expect(yaml).toContain("actions/configure-pages@v5");
    expect(yaml).toContain("actions/upload-pages-artifact@v3");
    expect(yaml).toContain("path: docs/.vitepress/dist");
    expect(yaml).toContain("actions/deploy-pages@v4");
    expect(yaml).toContain("github.event_name != 'pull_request'");
  });
});
