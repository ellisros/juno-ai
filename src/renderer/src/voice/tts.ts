const SENTENCE = /^(.*?[.!?…]+["')\]]*)(\s+|$)/s

export function cleanForSpeech(t: string): string {
  return t
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/[*_`#>~|]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ').trim()
}

export interface SpeakerOptions { voiceURI: string; rate: number; pitch: number }

/**
 * Speaks streamed text sentence by sentence so Juno starts talking before the reply is finished.
 * stop() cuts it off immediately (interruptible).
 */
export class Speaker {
  speaking = false
  onChange: (speaking: boolean) => void = () => {}
  private buf = ''
  private queue: string[] = []
  private finished = true
  private lastBoundary = 0
  private gen = 0
  private busy = false

  constructor(private opts: () => SpeakerOptions) {}

  static available(): boolean { return 'speechSynthesis' in window }

  begin(): void { this.stop(); this.finished = false }

  feed(delta: string): void {
    this.buf += delta
    for (let m = SENTENCE.exec(this.buf); m; m = SENTENCE.exec(this.buf)) {
      if (m[1].length < 24 && this.buf.length > m[0].length) break // wait to merge very short sentences
      this.enqueue(m[1]); this.buf = this.buf.slice(m[0].length)
    }
  }
  end(): void {
    if (this.buf.trim()) this.enqueue(this.buf)
    this.buf = ''; this.finished = true
    this.pump()
  }
  stop(): void {
    this.gen++
    this.queue = []; this.buf = ''; this.finished = true; this.busy = false
    if (Speaker.available()) speechSynthesis.cancel()
    this.set(false)
  }

  /** 0..1 pseudo-envelope: speechSynthesis exposes no audio, so word boundaries drive the pulse. */
  level(): number {
    if (!this.speaking) return 0
    const now = performance.now()
    return Math.min(1, 0.22 + 0.12 * Math.abs(Math.sin(now / 130)) + 0.5 * Math.exp(-(now - this.lastBoundary) / 140))
  }

  private enqueue(s: string): void {
    const c = cleanForSpeech(s)
    if (c) { this.queue.push(c); this.pump() }
  }
  private set(v: boolean): void { if (this.speaking !== v) { this.speaking = v; this.onChange(v) } }

  private pump(): void {
    if (!Speaker.available()) return
    if (this.busy) return
    const next = this.queue.shift()
    if (!next) { if (this.finished) this.set(false); return }
    const g = this.gen, o = this.opts()
    const u = new SpeechSynthesisUtterance(next)
    const v = speechSynthesis.getVoices().find((x) => x.voiceURI === o.voiceURI)
    if (v) { u.voice = v; u.lang = v.lang }
    u.rate = o.rate; u.pitch = o.pitch
    u.onstart = () => this.set(true)
    u.onboundary = () => { this.lastBoundary = performance.now() }
    const next_ = () => { if (g === this.gen) { this.busy = false; this.pump() } }
    u.onend = next_; u.onerror = next_
    this.busy = true
    speechSynthesis.speak(u)
    this.set(true)
  }
}
