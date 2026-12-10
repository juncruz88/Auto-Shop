import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Vitest runs every test except the Playwright browser specs.
    exclude: [...configDefaults.exclude, 'tests/browser/**', 'tests/browser-coopbook/**'],
  },
});
