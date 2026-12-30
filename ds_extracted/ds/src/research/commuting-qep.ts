/** Finite-round commuting Pauli-Z QEP diagnostic from arXiv:2612.46490v1
 * Eq. (4), (9) and Theorem S1. The fixed Pauli-X mask anticommutes with
 * every independently variable term; no general noncommuting simulation. */
export interface CommutingQepRequest {
  readonly qubits: number;
  readonly flipMask: number;
  readonly terms: ReadonlyArray<{
    readonly id: string;
    readonly zMask: number;
    readonly coefficient: number;
  }>;
  readonly outputId: string;
  readonly rounds: number;
  readonly coupling: number;
  readonly ancillaGap: number;
  readonly interactionTime: number;
  readonly probeHalfWidth: number;
  readonly maxWork: number;
}
function parity(mask: number) {
  let x = 0;
  while (mask) {
    mask &= mask - 1;
    x ^= 1;
  }
  return x;
}
function eigen(mask: number, state: number) {
  return parity(mask & state) ? -1 : 1;
}
const bounded = (x: number, min: number, max: number) => Number.isFinite(x) && x >= min && x <= max;
const int = (x: number, min: number, max: number) =>
  Number.isSafeInteger(x) && bounded(x, min, max);
export function evaluateCommutingQep(r: CommutingQepRequest) {
  if (
    !int(r.qubits, 1, 14) ||
    !int(r.rounds, 1, 1024) ||
    !bounded(Math.abs(r.coupling), 1e-6, 100) ||
    !bounded(r.ancillaGap, 1e-6, 100) ||
    !bounded(r.interactionTime, 1e-6, 100) ||
    !bounded(r.probeHalfWidth, 1e-6, 100) ||
    !int(r.maxWork, 1, 30_000_000) ||
    r.terms.length < 1 ||
    r.terms.length > 64
  )
    throw new RangeError('Invalid bounded QEP request');
  const N = 1 << r.qubits,
    ids = new Set<string>();
  if (!int(r.flipMask, 1, N - 1)) throw new RangeError('Invalid flip mask');
  for (const t of r.terms) {
    if (
      typeof t.id !== 'string' ||
      !t.id.trim() ||
      t.id.length > 128 ||
      ids.has(t.id) ||
      !int(t.zMask, 1, N - 1) ||
      !bounded(t.coefficient, -100, 100)
    )
      throw new RangeError('Invalid QEP term');
    if (parity(t.zMask & r.flipMask) !== 1)
      throw new RangeError('Fixed Pauli flip fails termwise anticommutation');
    ids.add(t.id);
  }
  const out = r.terms.findIndex((t) => t.id === r.outputId);
  if (out < 0) throw new RangeError('Unknown QEP output field');
  const compositionBound = 2 * (Math.floor(Math.log2(r.rounds)) + 1);
  const work = 3 * (N / 2) * (2 * r.terms.length + compositionBound);
  if (work > r.maxWork) throw new RangeError('QEP finite enumeration exceeds work cap');
  const alpha = r.coupling,
    tau = r.interactionTime,
    halfGap = r.ancillaGap / 2;
  function transition(E: number) {
    const offset = E - halfGap,
      omega = Math.hypot(offset, alpha),
      sin = Math.sin(tau * omega),
      cos = Math.cos(tau * omega);
    const a = (alpha / omega) ** 2;
    return {
      q: a * sin * sin,
      d: (2 * a * (tau * sin * cos - (sin * sin) / omega) * offset) / omega,
    };
  }
  function run(probe: number) {
    const exp = Array<number>(r.terms.length).fill(0),
      grad = Array<number>(r.terms.length).fill(0);
    let mass = 0,
      minPopulation = 1,
      maxPopulation = 0;
    for (let state = 0; state < N; state++) {
      const other = state ^ r.flipMask;
      if (state > other) continue;
      const phi = r.terms.map((t) => eigen(t.zMask, state));
      const E = r.terms.reduce((s, t, i) => s + t.coefficient * phi[i]!, 0) + probe * phi[out]!;
      const q = transition(E),
        opp = transition(-E),
        a = 1 - q.q - opp.q,
        dA = -q.d + opp.d;
      // u = N p(E), with opposite occupation N p(-E)=2-u.
      // Affine channel power and derivative by squaring; no division by
      // q+ + q- near a zero transition probability. Composition is valid
      // even when a is negative (oscillatory finite rounds).
      interface Affine {
        a: number;
        b: number;
        da: number;
        db: number;
      }
      const compose = (x: Affine, y: Affine): Affine => ({
        a: x.a * y.a,
        b: x.a * y.b + x.b,
        da: x.da * y.a + x.a * y.da,
        db: x.da * y.b + x.a * y.db + x.db,
      });
      let power: Affine = { a, b: 2 * opp.q, da: dA, db: -2 * opp.d },
        acc: Affine = { a: 1, b: 0, da: 0, db: 0 },
        rounds = r.rounds;
      while (rounds > 0) {
        if (rounds % 2 === 1) acc = compose(power, acc);
        rounds = Math.floor(rounds / 2);
        if (rounds > 0) power = compose(power, power);
      }
      const u = acc.a + acc.b,
        du = acc.da + acc.db;
      if (!Number.isFinite(u) || !Number.isFinite(du) || u < -1e-10 || u > 2 + 1e-10)
        throw new Error('QEP population recurrence violated physical range');
      mass += 2 / N;
      minPopulation = Math.min(minPopulation, u / N, (2 - u) / N);
      maxPopulation = Math.max(maxPopulation, u / N, (2 - u) / N);
      for (let i = 0; i < phi.length; i++) {
        exp[i]! += (2 * (u - 1) * phi[i]!) / N;
        grad[i]! += (2 * du * phi[out]! * phi[i]!) / N;
      }
    }
    return { exp, grad, mass, minPopulation, maxPopulation };
  }
  const central = run(0),
    plus = run(r.probeHalfWidth),
    minus = run(-r.probeHalfWidth);
  return {
    work,
    normalization: central.mass,
    minPopulation: central.minPopulation,
    maxPopulation: central.maxPopulation,
    output: central.exp[out]!,
    terms: r.terms.map((t, i) => ({
      id: t.id,
      expectation: central.exp[i]!,
      instantOutputDerivative: central.grad[i]!,
      fieldAveragedOutputDerivative: (plus.exp[i]! - minus.exp[i]!) / (2 * r.probeHalfWidth),
    })),
    collectiveCouplingControlledPauliGates: 2 * r.flipMask.toString(2).replace(/0/g, '').length,
    scope: 'finite-round-commuting-z-qep-simulation-not-hardware-or-full-training' as const,
  };
}
