import { env } from '@huggingface/transformers'
// Load the onnx wasm runtime from the app bundle instead of a CDN, so speech works offline and no remote code is executed.
import mjs from '../../../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import wasm from '../../../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'

export function useBundledRuntime(): void {
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = { mjs, wasm }
}
