import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const PREFIX = 'enc1:'
const stores = new Set<JsonStore<unknown>>()

/** Debounced, atomic JSON persistence. Encrypted with the OS keychain when it is available. */
export class JsonStore<T> {
  private data: T
  private timer: NodeJS.Timeout | null = null
  readonly file: string

  constructor(name: string, defaults: T, private encrypt = false) {
    this.file = join(app.getPath('userData'), name)
    mkdirSync(dirname(this.file), { recursive: true })
    this.data = this.load(defaults)
    stores.add(this as JsonStore<unknown>)
  }

  private load(defaults: T): T {
    if (!existsSync(this.file)) return defaults
    try {
      let raw = readFileSync(this.file, 'utf8')
      if (raw.startsWith(PREFIX)) raw = safeStorage.decryptString(Buffer.from(raw.slice(PREFIX.length), 'base64'))
      return JSON.parse(raw) as T
    } catch (err) {
      // Never silently discard user data: keep the unreadable file next to the fresh one.
      try { renameSync(this.file, `${this.file}.corrupt-${Date.now()}`) } catch { /* ignore */ }
      console.error(`[store] could not read ${this.file}:`, (err as Error).message)
      return defaults
    }
  }

  get(): T { return this.data }

  update(fn: (d: T) => void): void {
    fn(this.data)
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 300)
  }

  flush(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    let out = JSON.stringify(this.data)
    if (this.encrypt && safeStorage.isEncryptionAvailable()) out = PREFIX + safeStorage.encryptString(out).toString('base64')
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, out, { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}

export function flushAllStores(): void { for (const s of stores) s.flush() }
