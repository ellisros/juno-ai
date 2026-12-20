import { chunkForSynthesis, cleanForSpeech, SENTENCE } from './text'

export interface SpeakerOptions { engine: 'neural' | 'system'; neuralVoice: string; voiceURI: string; rate: number; pitch: number }

/** Curated Kokoro voices (graded by their authors); af_heart is the top-rated one. */
export const NEURAL_VOICES: [string, string][] = [
  ['af_heart', 'Heart (warm, US)'], ['af_bella', 'Bella (bright, US)'], ['af_nicole', 'Nicole (soft, US)'], ['af_sarah', 'Sarah (calm, US)'],
  ['am_michael', 'Michael (US)'], ['am_fenrir', 'Fenrir (deep, US)'], ['am_puck', 'Puck (playful, US)'],
  ['bf_emma', 'Emma (UK)'], ['bm_george', 'George (UK)'], ['bm_fable', 'Fable (UK)']
]

/**
 * Speaks streamed text sentence by sentence so Juno starts talking before its reply is finished.
 * Neural voice (on-device Kokoro) by default, with the system voice as a fallback. stop() cuts in immediately.
 */
export class Speaker {
  speaking = false
  onChange: (speaking: boolean) => void = () => {}
  /** Voice model download progress (first use only), or null. */
  onProgress: (pct: number | null) => void = () => {}
  /** Plain-language note when Juno had to fall back to the system voice. */
  onNotice: (msg: string | null) => void = () => {}

  private buf = ''
  private queue: string[] = []
  private finished = true
  private gen = 0
  private forceSystem = false
  // system engine
  private busy = false
  private lastBoundary = 0
  // neural engine
  private worker: Worker | null = null
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private wave: Uint8Array<ArrayBuffer> | null = null
  private ready: AudioBuffer[] = []
  private inFlight: { id: number; text: string; at: number } | null = null
  private playing: AudioBufferSourceNode | null = null
  private n = 0
  private first = true
  private samples: { synthMs: number; audioSec: number }[] = []
  private seen = 0

  constructor(private opts: () => SpeakerOptions) {}

  private get neural(): boolean { return this.opts().engine === 'neural' && !this.forceSystem }

  /** Start fetching the voice model in the background so the first reply is not delayed. */
  preload(): void { if (this.neural) this.getWorker().postMessage({ type: 'load' }) }

  begin(): void { this.stop(); this.finished = false; this.first = true }

  feed(delta: string): void {
    this.buf += delta
    // First words out as soon as there is a clause: the wait for the first sound is what people notice.
    if (this.first && this.neural) { const c = /^(.{14,}?[,;:—–])\s/s.exec(this.buf); if (c && !SENTENCE.test(this.buf)) { this.enqueue(c[1]); this.buf = this.buf.slice(c[0].length) } }
    for (let m = SENTENCE.exec(this.buf); m; m = SENTENCE.exec(this.buf)) {
      if (!this.first && m[1].length < 24 && this.buf.length > m[0].length) break // merge very short sentences
      this.enqueue(m[1]); this.buf = this.buf.slice(m[0].length)
    }
  }
  end(): void {
    if (this.buf.trim()) this.enqueue(this.buf)
    this.buf = ''; this.finished = true
    this.pump()
  }
  speak(text: string): void { this.begin(); this.feed(text); this.end() }

  stop(): void {
    this.gen++
    this.queue = []; this.buf = ''; this.finished = true; this.busy = false; this.ready = []; this.inFlight = null
    if ('speechSynthesis' in window) speechSynthesis.cancel()
    if (this.playing) { this.playing.onended = null; try { this.playing.stop() } catch { /* already stopped */ } this.playing = null }
    this.set(false)
  }

  /** 0..1 level the sphere follows: the real waveform for neural speech, a word-boundary pulse for system speech. */
  level(): number {
    if (!this.speaking) return 0
    if (this.analyser && this.wave && this.playing) {
      this.analyser.getByteTimeDomainData(this.wave)
      let sum = 0
      for (let i = 0; i < this.wave.length; i++) { const v = (this.wave[i] - 128) / 128; sum += v * v }
      return Math.min(1, Math.sqrt(sum / this.wave.length) * 4.2)
    }
    const now = performance.now()
    return Math.min(1, 0.2 + 0.1 * Math.abs(Math.sin(now / 130)) + 0.5 * Math.exp(-(now - this.lastBoundary) / 140))
  }

  private set(v: boolean): void { if (this.speaking !== v) { this.speaking = v; this.onChange(v) } }

  private enqueue(s: string): void {
    const c = cleanForSpeech(s)
    if (!c) return
    // Keep the first chunk short so Juno starts talking sooner; later ones can be longer and sound smoother.
    this.queue.push(...chunkForSynthesis(c, this.neural && this.first ? 60 : 260)); this.first = false
    this.set(true)
    this.pump()
  }

  private pump(): void { this.neural ? this.pumpNeural() : this.pumpSystem() }

  // ── neural ───────────────────────────────────────────────────
  private getWorker(): Worker {
    if (this.worker) return this.worker
    const w = new Worker(new URL('./neural.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<{ type: string; pct?: number; id?: number; pcm?: Float32Array; rate?: number; message?: string }>) => {
      const m = e.data
      if (m.type === 'progress') this.onProgress(m.pct ?? 0)
      else if (m.type === 'ready') this.onProgress(null)
      else if (m.type === 'audio' && m.id === this.inFlight?.id && m.pcm && m.rate) {
        const took = performance.now() - this.inFlight!.at
        this.inFlight = null
        const ctx = this.audio()
        const buf = ctx.createBuffer(1, m.pcm.length, m.rate)
        if (++this.seen > 1) this.samples.push({ synthMs: took, audioSec: buf.duration }) // first one includes model start-up
        if (this.tooSlow()) { this.ready.push(buf); this.neuralFailed('slower than real time', true); return }
        buf.copyToChannel(m.pcm as Float32Array<ArrayBuffer>, 0)
        this.ready.push(buf)
        this.playNext(); this.pumpNeural()
      } else if (m.type === 'error') this.neuralFailed(m.message)
    }
    w.onerror = () => this.neuralFailed('worker failed')
    this.worker = w
    return w
  }

  private audio(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 512
      this.wave = new Uint8Array(this.analyser.fftSize)
      this.analyser.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  private pumpNeural(): void {
    if (this.inFlight || this.ready.length >= 2) return
    const text = this.queue.shift()
    if (!text) { this.maybeDone(); return }
    const o = this.opts(), id = ++this.n
    this.inFlight = { id, text, at: performance.now() }
    this.getWorker().postMessage({ type: 'say', id, text, voice: o.neuralVoice, speed: o.rate })
  }

  private playNext(): void {
    if (this.playing || !this.ready.length) return
    const buf = this.ready.shift()!, ctx = this.audio(), src = ctx.createBufferSource(), g = this.gen
    src.buffer = buf; src.connect(this.analyser!)
    src.onended = () => { if (g !== this.gen) return; this.playing = null; this.playNext(); this.pumpNeural() }
    this.playing = src
    src.start()
    this.pumpNeural() // synthesise the next sentence while this one plays
  }

  private maybeDone(): void {
    if (this.finished && !this.queue.length && !this.ready.length && !this.inFlight && !this.playing && !this.busy) this.set(false)
  }

  /** If synthesis keeps falling behind playback, the pauses between sentences would be worse than a plainer voice. */
  private tooSlow(): boolean {
    if (this.samples.length < 3 || !('speechSynthesis' in window) || !speechSynthesis.getVoices().length) return false
    const recent = this.samples.slice(-4)
    return recent.reduce((a, x) => a + x.synthMs, 0) / 1000 > 2.2 * recent.reduce((a, x) => a + x.audioSec, 0)
  }

  private neuralFailed(message?: string, slow = false): void {
    console.warn('[voice] neural voice unavailable:', message)
    this.forceSystem = true
    this.onProgress(null)
    this.onNotice(slow
      ? 'The neural voice is too slow on this computer, so Juno switched to your system voice. You can change this in Settings → Voice.'
      : 'The neural voice could not load, so Juno is using your system voice. Check your connection and try again later.')
    if (this.inFlight) this.queue.unshift(this.inFlight.text)
    this.inFlight = null
    if (slow) this.playNext() // let what is already synthesised finish before the system voice takes over
    this.pumpSystem()
  }

  // ── system fallback ──────────────────────────────────────────
  private pumpSystem(): void {
    if (!('speechSynthesis' in window)) { this.queue = []; this.maybeDone(); return }
    if (this.busy) return
    const next = this.queue.shift()
    if (!next) { this.maybeDone(); return }
    const g = this.gen, o = this.opts()
    const u = new SpeechSynthesisUtterance(next)
    const v = speechSynthesis.getVoices().find((x) => x.voiceURI === o.voiceURI)
    if (v) { u.voice = v; u.lang = v.lang }
    u.rate = o.rate; u.pitch = o.pitch
    u.onboundary = () => { this.lastBoundary = performance.now() }
    const done = () => { if (g === this.gen) { this.busy = false; this.pumpSystem() } }
    u.onend = done; u.onerror = done
    this.busy = true
    speechSynthesis.speak(u)
  }

  dispose(): void { this.stop(); this.worker?.terminate(); void this.ctx?.close() }
}
