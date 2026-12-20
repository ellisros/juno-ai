import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Production CSP lives here (not in index.html) so Vite's dev server keeps working.
// connect-src lists only the hosts the on-device speech model needs (model weights + wasm runtime).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' blob: data: https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net",
  "object-src 'none'",
  "base-uri 'none'"
].join('; ')

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
    plugins: [
      react(),
      {
        name: 'juno-csp',
        apply: 'build',
        transformIndexHtml: (html) =>
          html.replace('<!--csp-->', `<meta http-equiv="Content-Security-Policy" content="${csp}" />`)
      }
    ],
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } },
    worker: { format: 'es' }
  }
})
