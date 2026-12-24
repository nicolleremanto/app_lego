export const SIZE = 512;

/** Per-channel contrast stretch, identical to the one used for training (ml/train.py). */
export function toTensor(rgba: ArrayLike<number>, S = SIZE): Float32Array {
  const P = S * S, out = new Float32Array(P * 3);
  for (let c = 0; c < 3; c++) {
    const h = new Uint32Array(256);
    for (let i = 0; i < P; i++) h[rgba[i * 4 + c]]++;
    const at = (q: number) => { let s = 0; for (let v = 0; v < 256; v++) if ((s += h[v]) >= q * P) return v; return 255; };
    const lo = at(0.015), hi = at(0.985);
    for (let i = 0; i < P; i++) out[c * P + i] = Math.min(1, Math.max(0, (rgba[i * 4 + c] - lo) / (hi - lo + 1e-3)));
  }
  return out;
}
export const sigmoid = (v: ArrayLike<number>) => Float32Array.from(v, (x) => 1 / (1 + Math.exp(-x)));
