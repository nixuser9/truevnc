import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * The production CSP lives in src/renderer/index.html. Vite's dev server needs
 * an inline React-refresh preamble and an HMR websocket, so relax the policy
 * only while serving (never in a build).
 */
function devCsp(): Plugin {
  return {
    name: 'truevnc-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace('connect-src ws://127.0.0.1:*', 'connect-src ws://127.0.0.1:* ws://localhost:* http://localhost:*')
    }
  }
}

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  preload: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: {
      // Sandboxed preloads cannot require() local files, so bundle everything
      // (only `electron` stays external).
      externalizeDeps: false,
      rollupOptions: { external: ['electron'] }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    // noVNC uses top-level await (WebCodecs H.264 probe).
    build: { target: 'esnext' },
    // noVNC ships native ESM; serve it as-is in dev instead of pre-bundling.
    optimizeDeps: { exclude: ['@novnc/novnc'] },
    plugins: [react(), tailwindcss(), devCsp()]
  }
})
