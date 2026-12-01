import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
const fontLicenses = {
  name: 'font-licenses',
  apply: 'build',
  generateBundle() {
    for (const font of ['inter','fraunces','literata']) {
      this.emitFile({ type: 'asset', fileName: 'font-licenses/'+font+'.txt', source: readFileSync(new URL('./node_modules/@fontsource-variable/'+font+'/LICENSE', import.meta.url), 'utf8') });
    }
  }
};
export default defineConfig({ plugins: [vue(), fontLicenses], base: './' });
