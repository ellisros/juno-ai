import { protocol } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ISOLATION_HEADERS, mimeFor, resolveAsset, SCHEME } from './assets'

/** Must run before app ready. */
export function declareAppScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])
}

/**
 * Serve the built UI from juno://app instead of file://. A real origin gives the page a working Cache API
 * (so the voice models are downloaded once), module workers, and cross-origin isolation.
 */
export function registerAppProtocol(): void {
  const root = join(__dirname, '../renderer')
  protocol.handle(SCHEME, async (req) => {
    const file = resolveAsset(root, new URL(req.url).pathname)
    if (!file) return new Response('Not found', { status: 404 })
    try {
      return new Response(await readFile(file), { headers: { 'Content-Type': mimeFor(file), ...ISOLATION_HEADERS } })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}
