/**
 * npm run test:plantuml — the texts of the PlantUML export passed to
 * PlantUML itself. Kept apart from npm test because it needs Java and
 * the jar fetched by `npm run plantuml:fetch`; without them it fails
 * at once, saying so.
 */

import { defineConfig } from 'vitest/config';

import { checkSyntax } from './scripts/plantuml.mjs';
import { browser, define, optimizeDeps } from './vitest.shared.js';

export default defineConfig({
  define,
  optimizeDeps,
  test: {
    name: 'plantuml',
    include: [ 'test/plantuml/**/*.spec.js' ],
    globalSetup: [ './test/plantuml/global-setup.js' ],
    browser: {
      ...browser,
      commands: {

        // runs in Node: the text goes to PlantUML on its standard input
        async plantumlSyntax(context, text) {
          if (typeof text !== 'string') {
            throw new TypeError('plantumlSyntax : le texte doit être une chaîne');
          }

          return checkSyntax(text);
        }
      }
    }
  }
});
