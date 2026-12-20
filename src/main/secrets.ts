import { safeStorage } from 'electron'
import type { AiStatus } from '@shared/types'
import { JsonStore } from './store'
import { settings } from './settings'

/**
 * API key storage. The key is encrypted with the OS keychain (safeStorage) and only ever lives in
 * the main process. If the OS cannot encrypt, it is held in memory for the session instead of
 * being written to disk in plain text; the env var JUNO_ARCHITECT_API_KEY always works.
 */
const file = new JsonStore<{ aiKey?: string; vault?: Record<string, string> }>('secrets.json', {})
const sessionVault = new Map<string, string>()
let sessionKey: string | null = null

export const secureStorageAvailable = (): boolean => safeStorage.isEncryptionAvailable()

export function getApiKey(): { key: string; source: 'stored' | 'env' } | null {
  if (sessionKey) return { key: sessionKey, source: 'stored' }
  const enc = file.get().aiKey
  if (enc && secureStorageAvailable()) {
    try { return { key: safeStorage.decryptString(Buffer.from(enc, 'base64')), source: 'stored' } } catch { /* fall through */ }
  }
  const env = process.env.JUNO_ARCHITECT_API_KEY?.trim()
  return env ? { key: env, source: 'env' } : null
}

export function saveApiKey(key: string): void {
  const trimmed = key.trim()
  if (secureStorageAvailable()) {
    file.update((d) => { d.aiKey = safeStorage.encryptString(trimmed).toString('base64') })
    file.flush()
    sessionKey = null
  } else {
    sessionKey = trimmed
  }
}

export function clearApiKey(): void {
  sessionKey = null
  file.update((d) => { delete d.aiKey })
  file.flush()
}

export function aiStatus(): AiStatus {
  const k = getApiKey()
  const { baseUrl, model } = settings.get().ai
  return {
    configured: !!(k && baseUrl && model), hasKey: !!k, keySource: k?.source ?? 'none',
    secureStorage: secureStorageAvailable(), baseUrl, model
  }
}

/** Small named secrets for integrations (Spotify refresh token, Hue user, Home Assistant token). Same rules as the API key. */
export const vault = {
  get(name: string): string | null {
    const mem = sessionVault.get(name)
    if (mem) return mem
    const enc = file.get().vault?.[name]
    if (!enc || !secureStorageAvailable()) return null
    try { return safeStorage.decryptString(Buffer.from(enc, 'base64')) } catch { return null }
  },
  set(name: string, value: string): void {
    if (!secureStorageAvailable()) { sessionVault.set(name, value); return }
    sessionVault.delete(name)
    file.update((d) => { (d.vault ??= {})[name] = safeStorage.encryptString(value).toString('base64') })
    file.flush()
  },
  clear(name: string): void {
    sessionVault.delete(name)
    file.update((d) => { if (d.vault) delete d.vault[name] })
    file.flush()
  }
}
