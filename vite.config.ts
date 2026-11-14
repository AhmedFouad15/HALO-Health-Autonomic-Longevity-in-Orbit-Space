import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import dotenv from 'dotenv';
import {defineConfig} from 'vite';

dotenv.config();

export default defineConfig(() => {
  const demoModeVal = process.env.DEMO_MODE ?? process.env.VITE_DEMO_MODE ?? 'true';
  return {
    plugins: [react(), tailwindcss()],
    define: {
      'import.meta.env.DEMO_MODE': JSON.stringify(demoModeVal),
      'import.meta.env.VITE_DEMO_MODE': JSON.stringify(demoModeVal),
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
