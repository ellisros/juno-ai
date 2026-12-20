import type { Memory } from '@shared/types'

const STOP = new Set('the and for with that this you your are was were have has had not but can will just about from what when where how who why him her his its our out all any get got let like want need please juno'.split(' '))
export const tokenize = (s: string): string[] =>
  s.toLowerCase().split(/[^a-z0-9']+/).filter((w) => w.length > 2 && !STOP.has(w))

/** Picks the memories worth showing the model: keyword overlap + a small recency/profile boost. */
export function rankMemories(memories: Memory[], query: string, limit: number, now = Date.now()): Memory[] {
  if (limit <= 0) return []
  const q = new Set(tokenize(query))
  return memories
    .map((m) => {
      const words = tokenize(m.text)
      const overlap = words.filter((w) => q.has(w)).length
      const ageDays = (now - m.updatedAt) / 86_400_000
      const score = overlap * 2 + (m.category === 'profile' || m.category === 'instruction' ? 1.2 : 0) + Math.max(0, 0.8 - ageDays / 60)
      return { m, overlap, score }
    })
    .filter((x) => x.overlap > 0 || x.m.category === 'profile' || x.m.category === 'instruction')
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.m)
}
