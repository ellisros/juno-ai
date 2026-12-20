/** Speech-to-text runs on this device (Whisper via WebAssembly). Audio never leaves the machine. */
export class Stt {
  private worker = new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module' })
  private pending = new Map<number, { ok(t: string): void; fail(e: Error): void }>()
  private n = 0
  /** Set when the model is downloading (first use only): 0..100, or null when idle. */
  onProgress: (pct: number | null) => void = () => {}

  constructor(private model: string) {
    this.worker.onmessage = (e: MessageEvent<{ type: string; pct?: number; id?: number; text?: string; message?: string }>) => {
      const m = e.data
      if (m.type === 'progress') this.onProgress(m.pct ?? 0)
      else if (m.type === 'ready') this.onProgress(null)
      else if (m.id !== undefined) {
        const p = this.pending.get(m.id); this.pending.delete(m.id)
        if (m.type === 'result') p?.ok(m.text ?? '')
        else { this.onProgress(null); p?.fail(new Error(m.message ?? 'Speech recognition failed')) }
      }
    }
  }

  preload(): void { this.worker.postMessage({ type: 'load', model: this.model }) }

  transcribe(pcm: Float32Array): Promise<string> {
    const id = ++this.n
    return new Promise((ok, fail) => {
      this.pending.set(id, { ok, fail })
      this.worker.postMessage({ type: 'transcribe', model: this.model, id, pcm }, [pcm.buffer])
    })
  }
  dispose(): void { this.worker.terminate() }
}

/** Whisper emits tags like [BLANK_AUDIO] or (music) for silence/noise; treat those as nothing. */
export function cleanTranscript(t: string): string {
  return t.replace(/\[[^\]]*\]|\([^)]*\)|♪[^♪]*♪?/g, ' ').replace(/\s+/g, ' ').trim()
}
