/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers'

import { useBundledRuntime } from './ort'

env.allowLocalModels = false
useBundledRuntime()
type Asr = (a: Float32Array, o?: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>
let asr: Promise<Asr> | null = null
let loaded = ''

function load(model: string): Promise<Asr> {
  if (asr && loaded === model) return asr
  loaded = model
  asr = pipeline('automatic-speech-recognition', `Xenova/whisper-${model}`, {
    dtype: 'q8', device: 'wasm',
    progress_callback: (p: { status: string; progress?: number }) => {
      if (p.status === 'progress') postMessage({ type: 'progress', pct: Math.round(p.progress ?? 0) })
    }
  }).then((p) => { postMessage({ type: 'ready' }); return p as unknown as Asr })
  asr.catch(() => { asr = null })
  return asr
}

self.onmessage = async (e: MessageEvent<{ type: 'load' | 'transcribe'; model: string; id?: number; pcm?: Float32Array }>) => {
  const { type, model, id, pcm } = e.data
  try {
    const run = await load(model)
    if (type === 'transcribe' && pcm) {
      const r = await run(pcm, { language: 'english', task: 'transcribe' })
      postMessage({ type: 'result', id, text: (Array.isArray(r) ? r[0] : r).text })
    }
  } catch (err) {
    postMessage({ type: 'error', id, message: (err as Error).message })
  }
}
