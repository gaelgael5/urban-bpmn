import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const define = {
  __URBAN_BPMN_VERSION__: JSON.stringify(pkg.version)
};

// In the development container a Chromium matching the pre-installed
// Playwright lives at a fixed path; CI installs browsers the normal way.
const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || undefined;

export default defineConfig({
  define,
  optimizeDeps: {
    include: [
      'bpmn-js/lib/Modeler',
      'bpmn-js/lib/NavigatedViewer',
      'bpmn-js/lib/Viewer',
      'bpmn-js/lib/features/di-ordering',
      'mermaid',
      'mermaid10',
      'bpmn-moddle'
    ]
  },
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
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            provider: playwright({
              launchOptions: {
                executablePath,
                args: [ '--no-sandbox' ]
              }
            }),
            instances: [
              { browser: 'chromium' }
            ]
          }
        }
      }
    ]
  }
});
