import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const pkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')
) as { version?: string };

export default defineConfig(() => {
  return {
    base: '/Genshin/',
    publicDir: false as const,
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version || '1.0.0'),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const dataDir = path.resolve(__dirname, 'data');
          const distData = path.resolve(distDir, 'data');
          if (fs.existsSync(distDir) && fs.existsSync(dataDir)) {
            fs.cpSync(dataDir, distData, {recursive: true, force: true});
          }
          const faviconSrc = path.resolve(__dirname, 'favicon.svg');
          const faviconDest = path.resolve(distDir, 'favicon.svg');
          if (fs.existsSync(distDir) && fs.existsSync(faviconSrc)) {
            fs.copyFileSync(faviconSrc, faviconDest);
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
