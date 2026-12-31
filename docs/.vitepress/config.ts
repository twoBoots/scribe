import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitepress";

export default defineConfig({
  title: "Scribe",
  description: "Browser-first TinyASR speech-to-text for Vue, React, and Svelte",
  base: "/scribe/",
  ignoreDeadLinks: false,
  cleanUrls: false,
  vite: {
    resolve: {
      alias: {
        "@twoBoots/scribe": fileURLToPath(new URL("../../src/index.ts", import.meta.url)),
      },
    },
  },
  themeConfig: {
    nav: [
      { text: "Guide", link: "/guide/getting-started" },
      { text: "Core API", link: "/api/core" },
      { text: "Frameworks", link: "/guides/vue" },
      { text: "Errors", link: "/reference/errors" },
      { text: "Demo", link: "/demo" },
    ],
    sidebar: [
      {
        text: "Guide",
        items: [
          { text: "Getting Started", link: "/guide/getting-started" },
          { text: "TinyASR Assets & Caching", link: "/guide/assets-and-caching" },
          { text: "Context Biasing", link: "/guide/context-biasing" },
        ],
      },
      {
        text: "Core API",
        items: [{ text: "createScribe", link: "/api/core" }],
      },
      {
        text: "Framework Guides",
        items: [
          { text: "Vue (useScribe)", link: "/guides/vue" },
          { text: "React (useScribe)", link: "/guides/react" },
          { text: "Svelte (useScribe)", link: "/guides/svelte" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "Error Codes & Troubleshooting", link: "/reference/errors" },
          { text: "Interactive Demo", link: "/demo" },
        ],
      },
    ],
    socialLinks: [{ icon: "github", link: "https://github.com/twoBoots/scribe" }],
    search: {
      provider: "local",
    },
  },
});
