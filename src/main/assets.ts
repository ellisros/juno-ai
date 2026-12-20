import { extname, join, normalize, sep } from 'node:path'

export const SCHEME = 'juno'
export const APP_ORIGIN = 'juno://app'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.map': 'application/json'
}
export const mimeFor = (file: string): string => MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'

/** Map a URL path to a file under `root`, or null if it escapes the root. */
export function resolveAsset(root: string, pathname: string): string | null {
  let p: string
  try { p = decodeURIComponent(pathname) } catch { return null }
  if (p === '/' || p === '') p = '/index.html'
  if (p.includes('\0')) return null
  const file = normalize(join(root, p))
  return file === root || file.startsWith(root + sep) ? file : null
}

/** Cross-origin isolation lets the speech models use several CPU threads (SharedArrayBuffer). */
export const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin'
} as const
