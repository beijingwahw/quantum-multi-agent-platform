/** Exact-statevector tangent propagation reference for shared QAOA angles,
 * arXiv:2612.45824v1 Eq. (3)/(5). No assumption that shared cost/mixer
 * generators have two eigenvalues; no online quantum metric estimate. */
import { createHash } from 'node:crypto';
export interface QaoaIsingGeometryRequest {
  readonly fields: readonly number[];
  readonly couplings: ReadonlyArray<{
    readonly left: number;
    readonly right: number;
    readonly coefficient: number;
  }>;
  /** Interleaved gamma,beta parameters, layer by layer. */
  readonly angles: readonly number[];
  readonly maxWork: number;
}
interface State {
  re: Float64Array;
  im: Float64Array;
}
const finite = (x: number) => Number.isFinite(x) && Math.abs(x) <= 1e6;
function inner(a: State, b: State) {
  let re = 0,
    im = 0;
  for (let i = 0; i < a.re.length; i++) {
    re += a.re[i]! * b.re[i]! + a.im[i]! * b.im[i]!;
    im += a.re[i]! * b.im[i]! - a.im[i]! * b.re[i]!;
  }
  return { re, im };
}
export function evaluateQaoaTangentQfim(r: QaoaIsingGeometryRequest) {
  const n = r.fields.length,
    m = r.angles.length;
  if (
    n < 1 ||
    n > 12 ||
    m < 2 ||
    m > 16 ||
    m % 2 !== 0 ||
    !Array.from(r.fields).every(finite) ||
    !Array.from(r.angles).every(finite) ||
    r.couplings.length > 66 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 50_000_000
  )
    throw new RangeError('Invalid bounded QAOA tangent model');
  const seen = new Set<string>();
  for (const e of r.couplings) {
    if (
      !Number.isSafeInteger(e.left) ||
      !Number.isSafeInteger(e.right) ||
      e.left < 0 ||
      e.right >= n ||
      e.left >= e.right ||
      !finite(e.coefficient) ||
      seen.has(e.left + ':' + e.right)
    )
      throw new RangeError('Invalid QAOA geometry coupling');
    seen.add(e.left + ':' + e.right);
  }
  const d = 1 << n;
  let work = 0;
  function charge(count: number) {
    work += count;
    if (work > r.maxWork) throw new RangeError('QAOA tangent work budget exceeded');
  }
  charge(d * (n + r.couplings.length));
  const h = Float64Array.from({ length: d }, (_, x) => {
    let e = 0;
    for (const [i, v] of r.fields.entries()) e += v * (1 - 2 * ((x >>> i) & 1));
    for (const q of r.couplings)
      e += q.coefficient * (1 - 2 * ((x >>> q.left) & 1)) * (1 - 2 * ((x >>> q.right) & 1));
    return e;
  });
  const state: State = { re: new Float64Array(d).fill(1 / Math.sqrt(d)), im: new Float64Array(d) };
  const tangents: State[] = [];
  const blank = (): State => ({ re: new Float64Array(d), im: new Float64Array(d) });
  function cost(s: State, g: number) {
    charge(d);
    for (let i = 0; i < d; i++) {
      const c = Math.cos(g * h[i]!),
        q = -Math.sin(g * h[i]!),
        re = s.re[i]!,
        im = s.im[i]!;
      s.re[i] = c * re - q * im;
      s.im[i] = q * re + c * im;
    }
  }
  function mixer(s: State, beta: number) {
    charge(d * n);
    const c = Math.cos(beta),
      q = Math.sin(beta);
    for (let bit = 0; bit < n; bit++) {
      const mask = 1 << bit;
      for (let x = 0; x < d; x++) {
        if (x & mask) continue;
        const y = x | mask,
          a = s.re[x]!,
          b = s.im[x]!,
          u = s.re[y]!,
          v = s.im[y]!;
        s.re[x] = c * a + q * v;
        s.im[x] = c * b - q * u;
        s.re[y] = c * u + q * b;
        s.im[y] = c * v - q * a;
      }
    }
  }
  for (let k = 0; k < m; k++) {
    const angle = r.angles[k]!;
    if (k % 2 === 0) {
      for (const v of [state, ...tangents]) cost(v, angle);
      charge(d);
      const t = blank();
      for (let i = 0; i < d; i++) {
        t.re[i] = h[i]! * state.im[i]!;
        t.im[i] = -h[i]! * state.re[i]!;
      }
      tangents.push(t);
    } else {
      for (const v of [state, ...tangents]) mixer(v, angle);
      charge(d * n);
      const t = blank();
      for (let i = 0; i < d; i++)
        for (let bit = 0; bit < n; bit++) {
          const x = i ^ (1 << bit);
          t.re[i]! += state.im[x]!;
          t.im[i]! -= state.re[x]!;
        }
      tangents.push(t);
    }
  }
  const norm = inner(state, state).re;
  if (Math.abs(norm - 1) > 1e-10) throw new Error('QAOA tangent state normalization failed');
  let energy = 0;
  for (let i = 0; i < d; i++) energy += h[i]! * (state.re[i]! ** 2 + state.im[i]! ** 2);
  const gradient = tangents.map((t) => {
    charge(d);
    let g = 0;
    for (let i = 0; i < d; i++)
      g += 2 * h[i]! * (t.re[i]! * state.re[i]! + t.im[i]! * state.im[i]!);
    return g;
  });
  // Project tangent vectors orthogonal to the final state. The real Gram
  // of projected complex columns is PSD by construction (up to roundoff).
  for (const t of tangents) {
    charge(2 * d);
    const overlap = inner(state, t);
    for (let i = 0; i < d; i++) {
      t.re[i]! -= state.re[i]! * overlap.re - state.im[i]! * overlap.im;
      t.im[i]! -= state.re[i]! * overlap.im + state.im[i]! * overlap.re;
    }
  }
  const metric = Array.from({ length: m }, () => new Array<number>(m).fill(0)),
    weakCommutativity = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  for (let i = 0; i < m; i++)
    for (let j = i; j < m; j++) {
      charge(d);
      const overlap = inner(tangents[i]!, tangents[j]!);
      const v = 4 * overlap.re;
      metric[i]![j] = v;
      metric[j]![i] = v;
      if (i !== j) {
        weakCommutativity[i]![j] = 4 * overlap.im;
        weakCommutativity[j]![i] = -4 * overlap.im;
      }
    }
  const trace = metric.reduce((sum, row, i) => sum + row[i]!, 0);
  const normalizedMetric =
    trace > 1e-20 ? metric.map((row) => row.map((v) => (v * m) / trace)) : null;
  return {
    digest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    energy,
    gradient,
    metric,
    weakCommutativity,
    normalizedMetric,
    trace,
    work,
    scope: 'bounded-statevector-tangent-reference-not-quantum-query-cost' as const,
  };
}
