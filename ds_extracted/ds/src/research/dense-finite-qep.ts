/** Small dense finite-round QEP oracle, arXiv:2612.46490v1 Eq. (1)–(9).
 * General noncommuting Pauli control terms satisfying the fixed chiral
 * anticommutation test; numerical complex matrix exponential and explicit
 * ancilla reset. No hardware or scalable solver claim. */
interface Matrix {
  n: number;
  re: Float64Array;
  im: Float64Array;
}
const mat = (n: number): Matrix => ({
  n,
  re: new Float64Array(n * n),
  im: new Float64Array(n * n),
});
function identity(n: number) {
  const a = mat(n);
  for (let i = 0; i < n; i++) a.re[i * n + i] = 1;
  return a;
}
function scale(a: Matrix, x: number) {
  const b = mat(a.n);
  for (let j = 0; j < a.re.length; j++) {
    b.re[j] = a.re[j]! * x;
    b.im[j] = a.im[j]! * x;
  }
  return b;
}
function add(a: Matrix, b: Matrix) {
  const c = mat(a.n);
  for (let j = 0; j < a.re.length; j++) {
    c.re[j] = a.re[j]! + b.re[j]!;
    c.im[j] = a.im[j]! + b.im[j]!;
  }
  return c;
}
function multiply(a: Matrix, b: Matrix) {
  const n = a.n,
    c = mat(n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const ar = a.re[i * n + k]!,
        ai = a.im[i * n + k]!;
      if (ar === 0 && ai === 0) continue;
      for (let j = 0; j < n; j++) {
        const br = b.re[k * n + j]!,
          bi = b.im[k * n + j]!;
        c.re[i * n + j]! += ar * br - ai * bi;
        c.im[i * n + j]! += ar * bi + ai * br;
      }
    }
  return c;
}
function adjoint(a: Matrix) {
  const b = mat(a.n);
  for (let i = 0; i < a.n; i++)
    for (let j = 0; j < a.n; j++) {
      b.re[j * a.n + i] = a.re[i * a.n + j]!;
      b.im[j * a.n + i] = -a.im[i * a.n + j]!;
    }
  return b;
}
function pauli(word: string) {
  const N = 1 << word.length,
    p = mat(N);
  for (let input = 0; input < N; input++) {
    let output = input,
      phase = 0;
    for (let i = 0; i < word.length; i++) {
      const bit = 1 << (word.length - 1 - i),
        one = (input & bit) !== 0;
      switch (word[i]) {
        case 'X':
          output ^= bit;
          break;
        case 'Y':
          output ^= bit;
          phase += one ? 3 : 1;
          break;
        case 'Z':
          if (one) phase += 2;
          break;
      }
    }
    const q = phase % 4,
      k = output * N + input;
    p.re[k] = [1, 0, -1, 0][q]!;
    p.im[k] = [0, 1, 0, -1][q]!;
  }
  return p;
}
function anticommutes(a: string, b: string) {
  let odd = false;
  for (let i = 0; i < a.length; i++) if (a[i] !== 'I' && b[i] !== 'I' && a[i] !== b[i]) odd = !odd;
  return odd;
}
function expUnitary(H: Matrix, t: number) {
  const n = H.n,
    A = mat(n);
  let norm = 0;
  for (let i = 0; i < n; i++) {
    let row = 0;
    for (let j = 0; j < n; j++) {
      const k = i * n + j;
      A.re[k] = t * H.im[k]!;
      A.im[k] = -t * H.re[k]!;
      row += Math.abs(A.re[k]) + Math.abs(A.im[k]);
    }
    norm = Math.max(norm, row);
  }
  const squarings = Math.max(0, Math.ceil(Math.log2(Math.max(1, 2 * norm)))),
    B = scale(A, 2 ** -squarings);
  let sum = identity(n),
    term = identity(n);
  for (let k = 1; k <= 24; k++) {
    term = scale(multiply(term, B), 1 / k);
    sum = add(sum, term);
  }
  for (let k = 0; k < squarings; k++) sum = multiply(sum, sum);
  const prod = multiply(sum, adjoint(sum));
  let error = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const k = i * n + j;
      error = Math.max(error, Math.hypot(prod.re[k]! - (i === j ? 1 : 0), prod.im[k]!));
    }
  if (!Number.isFinite(error) || error > 1e-9)
    throw new Error('Dense QEP exponential unitarity residual exceeds numerical gate');
  return { U: sum, error };
}
function traceProduct(a: Matrix, b: Matrix) {
  let re = 0,
    im = 0;
  for (let i = 0; i < a.n; i++)
    for (let j = 0; j < a.n; j++) {
      const x = i * a.n + j,
        y = j * a.n + i;
      re += a.re[x]! * b.re[y]! - a.im[x]! * b.im[y]!;
      im += a.re[x]! * b.im[y]! + a.im[x]! * b.re[y]!;
    }
  return { re, im };
}
export interface DenseFiniteQepRequest {
  readonly qubits: number;
  readonly flipPauli: string;
  readonly terms: ReadonlyArray<{
    readonly id: string;
    readonly pauli: string;
    readonly coefficient: number;
  }>;
  readonly outputId: string;
  readonly rounds: number;
  readonly coupling: number;
  readonly ancillaGap: number;
  readonly interactionTime: number;
  readonly probeHalfWidth: number;
}
const bounded = (x: number, l: number, h: number) => Number.isFinite(x) && x >= l && x <= h;
export function evaluateDenseFiniteQep(r: DenseFiniteQepRequest) {
  if (
    !Number.isSafeInteger(r.qubits) ||
    !bounded(r.qubits, 1, 3) ||
    !Number.isSafeInteger(r.rounds) ||
    !bounded(r.rounds, 1, 64) ||
    !bounded(Math.abs(r.coupling), 1e-6, 10) ||
    !bounded(r.ancillaGap, 1e-6, 10) ||
    !bounded(r.interactionTime, 1e-6, 5) ||
    !bounded(r.probeHalfWidth, 1e-6, 10) ||
    r.terms.length < 1 ||
    r.terms.length > 16
  )
    throw new RangeError('Invalid bounded dense QEP dimensions');
  const word = (p: string) => typeof p === 'string' && p.length === r.qubits && /^[IXYZ]+$/.test(p);
  if (!word(r.flipPauli)) throw new RangeError('Invalid fixed Pauli');
  const ids = new Set<string>();
  for (const t of r.terms) {
    if (
      typeof t.id !== 'string' ||
      !t.id.trim() ||
      t.id.length > 128 ||
      ids.has(t.id) ||
      !word(t.pauli) ||
      !bounded(t.coefficient, -10, 10)
    )
      throw new RangeError('Invalid dense QEP term');
    if (!anticommutes(r.flipPauli, t.pauli))
      throw new RangeError('Dense QEP term violates fixed anticommutation');
    ids.add(t.id);
  }
  const output = r.terms.findIndex((t) => t.id === r.outputId);
  if (output < 0) throw new RangeError('Unknown output field');
  const N = 1 << r.qubits,
    terms = r.terms.map((t) => pauli(t.pauli)),
    joint = r.terms.map((t) => pauli(t.pauli + 'I'));
  const fixed = add(
    scale(pauli('I'.repeat(r.qubits) + 'Z'), -r.ancillaGap / 2),
    scale(pauli(r.flipPauli + 'X'), r.coupling),
  );
  let maxUnitarityResidual = 0,
    maxTraceResidual = 0,
    maxHermiticityResidual = 0,
    maxObservableImaginary = 0;
  function run(probe: number) {
    let H = fixed;
    for (const [i, t] of r.terms.entries())
      H = add(H, scale(joint[i]!, t.coefficient + (i === output ? probe : 0)));
    const { U, error } = expUnitary(H, r.interactionTime);
    maxUnitarityResidual = Math.max(maxUnitarityResidual, error);
    const kraus = [0, 1].map((a) => {
      const K = mat(N);
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          const x = i * N + j,
            y = (2 * i + a) * (2 * N) + 2 * j;
          K.re[x] = U.re[y]!;
          K.im[x] = U.im[y]!;
        }
      return { K, Kdag: adjoint(K) };
    });
    let rho = scale(identity(N), 1 / N);
    for (let k = 0; k < r.rounds; k++)
      rho = add(
        multiply(multiply(kraus[0]!.K, rho), kraus[0]!.Kdag),
        multiply(multiply(kraus[1]!.K, rho), kraus[1]!.Kdag),
      );
    const tr = traceProduct(identity(N), rho),
      dag = adjoint(rho);
    maxTraceResidual = Math.max(maxTraceResidual, Math.hypot(tr.re - 1, tr.im));
    for (let k = 0; k < rho.re.length; k++)
      maxHermiticityResidual = Math.max(
        maxHermiticityResidual,
        Math.hypot(rho.re[k]! - dag.re[k]!, rho.im[k]! - dag.im[k]!),
      );
    const obs = terms.map((A) => traceProduct(A, rho));
    for (const a of obs) maxObservableImaginary = Math.max(maxObservableImaginary, Math.abs(a.im));
    return obs.map((a) => a.re);
  }
  const mid = run(0),
    plus = run(r.probeHalfWidth),
    minus = run(-r.probeHalfWidth);
  const residual = Math.max(maxTraceResidual, maxHermiticityResidual, maxObservableImaginary);
  if (!Number.isFinite(residual) || residual > 1e-8)
    throw new Error('Dense QEP reduced-state numerical diagnostic failed');
  return {
    output: mid[output]!,
    jointDimension: 2 * N,
    unitaryEvaluations: 3,
    rounds: r.rounds,
    terms: r.terms.map((t, i) => ({
      id: t.id,
      expectation: mid[i]!,
      fieldAveragedOutputDerivative: (plus[i]! - minus[i]!) / (2 * r.probeHalfWidth),
    })),
    maxUnitarityResidual,
    maxTraceResidual,
    maxHermiticityResidual,
    maxObservableImaginary,
    scope:
      'small-numerical-noncommuting-qep-reset-replay-not-hardware-or-rigorous-roundoff-bound' as const,
  };
}
