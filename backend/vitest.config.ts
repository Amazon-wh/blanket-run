import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `tsc` emits source-adjacent test files into dist; only run the TS sources.
    exclude: [...configDefaults.exclude, '**/dist/**'],
  },
});
