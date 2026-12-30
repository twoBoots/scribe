import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'core/index': 'src/core/index.ts',
    'worker/index': 'src/worker/index.ts',
    'vue/index': 'src/vue/index.ts',
  },
  deps: {
    neverBundle: ['vue'],
  },
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'es2022',
});
