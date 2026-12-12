import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const configDir =
  typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command }) => {
  const hasBaseEnv = typeof process.env.VITE_BASE_PATH === 'string';
  const rawBase = process.env.VITE_BASE_PATH?.trim() || '';
  const isHostedCi =
    process.env.GITHUB_ACTIONS === 'true' ||
    process.env.VERCEL === '1' ||
    process.env.NETLIFY === 'true' ||
    process.env.CF_PAGES === '1';

  const base = rawBase
    ? rawBase.endsWith('/')
      ? rawBase
      : `${rawBase}/`
    : hasBaseEnv || isHostedCi
      ? '/'
      : command === 'build'
        ? './'
        : '/';

  return {
    base,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(configDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
