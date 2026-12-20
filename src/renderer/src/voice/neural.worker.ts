/// <reference lib="webworker" />
import { KokoroTTS } from 'kokoro-js'
import { useBundledRuntime } from './ort'

useBundledRuntime()

// Kokoro-82M: a small neural voice that runs on this device. Weights download once, then are cached.
let tts: Promise<KokoroTTS> | null = null
function load(): Promise<KokoroTTS> {
  tts ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8', device: 'wasm',
    progress_callback: (p: { status: string; file?: string; progress?: number }) => {
      if (p.status === 'progress' && String(p.file).endsWith('.onnx')) postMessage({ type: 'progress', pct: Math.round(p.progress ?? 0) })
    }
  }).then((t) => { postMessage({ type: 'ready' }); return t })
  tts.catch(() => { tts = null })
  return tts
}

self.onmessage = async (e: MessageEvent<{ type: 'load' | 'say'; id?: number; text?: string; voice?: string; speed?: number }>) => {
  const { type, id, text, voice, speed } = e.data
  try {
    const t = await load()
    if (type === 'say' && text) {
      const a = await t.generate(text, { voice: voice as never, speed })
      const pcm = a.audio as Float32Array
      postMessage({ type: 'audio', id, pcm, rate: a.sampling_rate }, [pcm.buffer])
    }
  } catch (err) {
    postMessage({ type: 'error', id, message: (err as Error).message })
  }
}
