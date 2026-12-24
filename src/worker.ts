import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import { analyze } from './engine/analyze';
import { SIZE, sigmoid, toTensor } from './engine/net';

ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
ort.env.wasm.numThreads = 1; // GitHub Pages cannot send the headers that threads need

let session: Promise<ort.InferenceSession> | undefined;
let last: { rgba: Uint8ClampedArray; prob: Float32Array } | undefined;

self.onmessage = async (e: MessageEvent<{ id: number; model: string; rgba?: Uint8ClampedArray; n: number }>) => {
  const { id, model, rgba, n } = e.data;
  try {
    if (rgba) {
      session ??= ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
      session.catch(() => (session = undefined));
      const s = await session;
      const r = await s.run({ image: new ort.Tensor('float32', toTensor(rgba), [1, 3, SIZE, SIZE]) });
      last = { rgba, prob: sigmoid(r.logits.data as Float32Array) };
    }
    if (!last) throw new Error('no picture');
    self.postMessage({ id, scene: analyze(last.rgba, last.prob, SIZE, n) });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
