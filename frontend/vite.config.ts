import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'دیلو — مچ شدن در دنیای واقعی',
        short_name: 'دیلو',
        description: 'برای آشنایی واقعی، در رویدادهای واقعی',
        lang: 'fa',
        dir: 'rtl',
        start_url: '/app/events',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        theme_color: '#0B0B0B',
        background_color: '#0B0B0B',
        icons: [
          { src: '/icons/deelow-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/deelow-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/deelow-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,svg,webp,png,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/public-media/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'deelow-public-media-v1', expiration: { maxEntries: 80, maxAgeSeconds: 86400 } },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
          },
        ],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000' },
      '/media': { target: 'http://127.0.0.1:8000' },
    },
  },
  build: { sourcemap: false, target: 'es2022' },
})
