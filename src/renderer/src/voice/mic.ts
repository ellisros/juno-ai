export type Gate = 'listen' | 'barge' | 'off'
export interface MicOptions {
  deviceId?: string
  silenceMs: number
  onLevel(level: number): void
  onSpeechStart(): void
  onUtterance(pcm: Float32Array, ms: number): void
}

const WORKLET = `class Cap extends AudioWorkletProcessor { process(i){ const c=i[0][0]; if(c) this.port.postMessage(c.slice(0)); return true } } registerProcessor('cap', Cap)`
const RATE = 16000
const PREROLL = Math.round(RATE * 0.35)

/**
 * Microphone capture with a simple adaptive voice-activity detector.
 * Audio is only buffered in memory while someone is speaking, and only ever handed to the local speech model.
 */
export class Mic {
  gate: Gate = 'listen'
  private ctx!: AudioContext
  private stream!: MediaStream
  private pre: Float32Array[] = []
  private preLen = 0
  private rec: Float32Array[] = []
  private recLen = 0
  private speaking = false
  private silent = 0
  private recent: boolean[] = []
  private floor = 0.004
  private smooth = 0

  private constructor(private o: MicOptions) {}

  static async open(o: MicOptions): Promise<Mic> {
    const m = new Mic(o)
    m.stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: o.deviceId ? { exact: o.deviceId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    })
    m.ctx = new AudioContext({ sampleRate: RATE })
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }))
    await m.ctx.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const node = new AudioWorkletNode(m.ctx, 'cap')
    node.port.onmessage = (e) => m.feed(e.data as Float32Array)
    m.ctx.createMediaStreamSource(m.stream).connect(node)
    return m
  }

  close(): void {
    this.stream.getTracks().forEach((t) => t.stop()) // releases the OS mic indicator
    void this.ctx.close()
    this.o.onLevel(0)
  }

  private feed(chunk: Float32Array): void {
    let sum = 0
    for (let i = 0; i < chunk.length; i++) sum += chunk[i] * chunk[i]
    const rms = Math.sqrt(sum / chunk.length)
    this.smooth = this.smooth * 0.7 + rms * 0.3
    this.o.onLevel(this.gate === 'off' ? 0 : Math.min(1, this.smooth * 9))
    if (this.gate === 'off') { this.reset(); return }

    if (!this.speaking) this.floor = Math.max(0.0015, this.floor * 0.995 + rms * 0.005)
    const barge = this.gate === 'barge'
    const thr = Math.max(barge ? 0.05 : 0.014, this.floor * (barge ? 7 : 3.5))
    const loud = rms > thr
    this.recent.push(loud); if (this.recent.length > 10) this.recent.shift()
    const need = barge ? 9 : 5

    if (!this.speaking) {
      this.pre.push(chunk); this.preLen += chunk.length
      while (this.preLen > PREROLL) this.preLen -= this.pre.shift()!.length
      if (this.recent.filter(Boolean).length >= need) {
        this.speaking = true; this.silent = 0
        this.rec = [...this.pre]; this.recLen = this.preLen; this.pre = []; this.preLen = 0
        this.o.onSpeechStart()
      }
      return
    }
    this.rec.push(chunk); this.recLen += chunk.length
    this.silent = rms < thr * 0.8 ? this.silent + chunk.length : 0
    const ended = this.silent > (this.o.silenceMs / 1000) * RATE
    if (ended || this.recLen > RATE * 30) {
      const out = new Float32Array(this.recLen)
      let off = 0
      for (const c of this.rec) { out.set(c, off); off += c.length }
      const voiced = (this.recLen - this.silent) / RATE * 1000
      this.reset()
      if (voiced > 280) this.o.onUtterance(out, voiced)
    }
  }

  private reset(): void { this.speaking = false; this.rec = []; this.recLen = 0; this.silent = 0; this.recent = []; this.pre = []; this.preLen = 0 }
}
