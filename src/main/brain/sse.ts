/** Incremental Server-Sent-Events parser: feed text chunks, get complete `data:` payloads back. */
export class SSEParser {
  private buf = ''
  push(chunk: string): string[] {
    this.buf += chunk
    const out: string[] = []
    let idx: number
    while ((idx = this.buf.search(/\r?\n\r?\n/)) !== -1) {
      const block = this.buf.slice(0, idx)
      this.buf = this.buf.slice(idx).replace(/^\r?\n\r?\n/, '')
      const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, ''))
      if (data.length) out.push(data.join('\n'))
    }
    return out
  }
}

interface RawToolDelta { index?: number; id?: string; function?: { name?: string; arguments?: string } }

/** Streams deliver tool calls in fragments keyed by index; stitch them together. */
export class ToolCallAccumulator {
  private calls = new Map<number, { id: string; name: string; args: string }>()
  add(deltas: RawToolDelta[]): void {
    for (const d of deltas) {
      const i = d.index ?? 0
      const cur = this.calls.get(i) ?? { id: '', name: '', args: '' }
      if (d.id) cur.id = d.id
      if (d.function?.name) cur.name += d.function.name
      if (d.function?.arguments) cur.args += d.function.arguments
      this.calls.set(i, cur)
    }
  }
  result(): { id: string; name: string; arguments: string }[] {
    return [...this.calls.entries()].sort((a, b) => a[0] - b[0])
      .map(([i, c]) => ({ id: c.id || `call_${i}_${Date.now().toString(36)}`, name: c.name, arguments: c.args || '{}' }))
      .filter((c) => c.name)
  }
}
