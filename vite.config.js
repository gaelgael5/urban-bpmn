import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  define: {
    __URBAN_BPMN_VERSION__: JSON.stringify(pkg.version)
  },
  build: {
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      name: 'UrbanBpmn',
      fileName: 'urban-bpmn',
      formats: [ 'es' ]
    },
    sourcemap: true
  }
});
