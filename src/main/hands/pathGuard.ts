import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

/** Directories and files Juno must never touch, even inside an allowed folder. */
const BLOCKED = new Set(['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.npmrc', '.netrc', '.git-credentials', '.env', 'id_rsa', 'id_ed25519', 'keychains', 'cookies', 'login data'])
const SECRET_EXT = /\.(pem|key|p12|pfx|kdbx)$/i

export function expandHome(p: string, home = homedir()): string {
  return p === '~' ? home : p.startsWith('~/') || p.startsWith('~\\') ? join(home, p.slice(2)) : p
}

export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function isBlocked(target: string): boolean {
  const base = target.split(sep).pop()?.toLowerCase() ?? ''
  return target.split(sep).some((seg) => BLOCKED.has(seg.toLowerCase())) || SECRET_EXT.test(base) || base.startsWith('.env')
}

/** Resolve a user/model-supplied path against the allowed roots. Throws a user-readable error. */
export function guardPath(input: string, roots: string[], home = homedir()): string {
  if (!input || input.includes('\0')) throw new Error('Invalid path.')
  const abs = resolve(roots[0] ?? home, expandHome(input, home))
  if (!roots.some((r) => isInside(r, abs))) throw new Error('That location is outside the folders Juno may access. You can add it in Settings → Computer.')
  if (isBlocked(abs)) throw new Error('Juno never accesses credential or key files.')
  return abs
}

/** Programs and scripts: Juno may read and write documents but never opens or downloads something that runs. */
export const isRunnable = (p: string) => /\.(exe|bat|cmd|com|msi|msp|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|scr|lnk|url|hta|reg|dll|jar|sh|command|app|appimage|desktop|cpl|pif|gadget|apk|dmg|pkg)$/i.test(p)
