export const SENTENCE = /^(.*?[.!?…]+["')\]]*)(\s+|$)/s

export function cleanForSpeech(t: string): string {
  return t
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>~|]+/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ').trim()
}

/** Kokoro handles roughly 500 tokens; keep every chunk comfortably under that. */
export function chunkForSynthesis(s: string, max = 260): string[] {
  if (s.length <= max) return [s]
  const out: string[] = []
  let rest = s
  while (rest.length > max) {
    let cut = Math.max(rest.lastIndexOf(', ', max), rest.lastIndexOf('; ', max), rest.lastIndexOf(' ', max))
    if (cut < max / 3) cut = max
    out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1)
  }
  if (rest.trim()) out.push(rest.trim())
  return out
}

