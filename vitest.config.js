import { defineConfig } from 'vitest/config';

import { browser, define, optimizeDeps } from './vitest.shared.js';

export default defineConfig({
  define,
  optimizeDeps,
  test: {
    projects: [
      {
        define,
        test: {
          name: 'unit',
          environment: 'node',
          include: [ 'test/unit/**/*.spec.js' ]
        }
      },
      {
        define,
        test: {
          name: 'browser',
          include: [ 'test/browser/**/*.spec.js' ],
          browser
        }
      }
    ]
  }
});
