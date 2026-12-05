import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// build of the demonstration site (GitHub Pages)
export default defineConfig({
  define: {
    __URBAN_BPMN_VERSION__: JSON.stringify(pkg.version)
  },
  root: resolve(import.meta.dirname),
  base: './',
  build: {
    outDir: resolve(import.meta.dirname, '../dist-site'),
    emptyOutDir: true
  }
});
