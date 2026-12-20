import { env } from '@huggingface/transformers'
// Load the onnx wasm runtime from the app bundle instead of a CDN, so speech works offline and no remote code is executed.
import mjs from '../../../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import wasm from '../../../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'

export function useBundledRuntime(): void {
  const w = env.backends.onnx.wasm
  if (!w) return
  w.wasmPaths = { mjs, wasm }
  // Multi-threaded wasm needs crossOriginIsolated (the juno:// scheme sets it); more threads than cores only add overhead.
  w.numThreads = Math.max(1, Math.min(8, navigator.hardwareConcurrency || 4))
}
