// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const repo: string = process.env.VITE_REPO_URL ?? (typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository?.url ?? ''));

export default defineConfig({
  // Relative base so the build works under any GitHub Pages path.
  base: './',
  define: {
    __REPO_URL__: JSON.stringify(/^https:\/\//.test(repo) ? repo.replace(/\.git$/, '') : ''),
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'ThermalCheck',
        short_name: 'ThermalCheck',
        description: 'Analyse radiometric thermal images in the browser. Files never leave your device.',
        theme_color: '#0f1114',
        background_color: '#0e1013',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'] },
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
