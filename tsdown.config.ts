import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'core/index': 'src/core/index.ts',
    'svelte/index': 'src/svelte/index.ts',
  },
  deps: {
    neverBundle: [/^svelte(\/.*)?$/],
  },
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2022',
});
