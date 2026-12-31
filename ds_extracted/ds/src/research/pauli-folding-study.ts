/** A bounded Pauli-transfer reference for complete odd-fold Richardson ZNE. */
import { createHash } from 'node:crypto';
export interface FoldingPauliFault {
  /** I/X/Y/Z in ascending wire order, q0 first. */
  readonly pauli: string;
  /** Fault probability is p * rate; all rates on each visit sum to <= 1. */
  readonly rate: number;
}
export interface FoldingPauliRotation {
  readonly pauli: string;
  /** U = exp(-i angle P / 2). */
  readonly angle: number;
  readonly faults: readonly FoldingPauliFault[];
}
export interface FoldingObservable {
  readonly id: string;
  readonly terms: ReadonlyArray<{ readonly pauli: string; readonly weight: number }>;
}
export type FoldingNoisePlacement = 'post' | 'symmetric-half-strength';
export interface PauliFoldingRequest {
  readonly contextId: string;
  readonly initialBasis: string;
  readonly rotations: readonly FoldingPauliRotation[];
  readonly observables: readonly FoldingObservable[];
  readonly p: number;
  readonly order: 1 | 2 | 3 | 4;
  /** Symmetric mode uses two independently sampled p/2 channels, not a channel square root. */
  readonly noisePlacement?: FoldingNoisePlacement;
  readonly maxWork?: number;
}
interface FoldMetrics {
  readonly ideal: number;
  readonly localNodeMeans: readonly number[];
  readonly globalNodeMeans: readonly number[];
  readonly localEstimate: number;
  readonly globalEstimate: number;
  readonly localBias: number;
  readonly globalBias: number;
  readonly localLinearResidual: number;
  readonly globalLinearResidual: number;
  readonly localQuadraticResidual: number;
  readonly globalQuadraticResidual: number;
  /** Eq. (36), inferred from the three-fold difference, not a numeric derivative. */
  readonly foldingSusceptibility: number;
}
export interface PauliFoldingObservableReport extends FoldMetrics {
  readonly id: string;
  readonly terms: ReadonlyArray<FoldMetrics & { readonly pauli: string; readonly weight: number }>;
  readonly aggregateMasksWorsenedTerm: boolean;
}
export interface PauliFoldingReport {
  readonly modelDigest: string;
  readonly noisePlacement: FoldingNoisePlacement;
  readonly order: number;
  readonly factors: readonly number[];
  readonly weights: readonly number[];
  readonly p: number;
  readonly workUnits: number;
  readonly results: readonly PauliFoldingObservableReport[];
}
const DIGITS = 'IXYZ';
const HARD_WORK = 20_000_000;
function encode(word: string, n: number): number {
  if (typeof word !== 'string' || word.length !== n || !/^[IXYZ]+$/.test(word))
    throw new RangeError('Invalid Pauli word');
  let code = 0;
  for (let j = 0; j < n; j++) code |= DIGITS.indexOf(word[j]!) << (2 * j);
  return code;
}
/** Phase exponent of P Q expressed in i^phase times canonical Pauli. */
function productPhase(p: number, q: number, n: number): number {
  let phase = 0;
  for (let j = 0; j < n; j++) {
    const a = (p >>> (2 * j)) & 3,
      b = (q >>> (2 * j)) & 3;
    if (a !== 0 && b !== 0 && a !== b) phase += (a % 3) + 1 === b ? 1 : 3;
  }
  return phase & 3;
}
function richardson(factors: readonly number[]): number[] {
  return factors.map((s, i) => factors.reduce((w, t, j) => (j === i ? w : (w * t) / (t - s)), 1));
}
interface Gate {
  readonly partner: Uint32Array;
  readonly sign: Int8Array;
  readonly slope: Float64Array;
  readonly cos: number;
  readonly sin: number;
}
interface State {
  readonly zero: Float64Array;
  readonly first: Float64Array;
  readonly second: Float64Array;
  readonly finite: Float64Array;
}
/** Exact polynomial coefficients through p^2 and direct finite-p evaluation
 * for declared Pauli rotations with stationary independent post-visit or
 * explicitly symmetric half-strength noise.
 * Computation is deterministic binary64; the result is not a physical noise
 * calibration, confidence interval, or hardware advantage claim.
 *
 * arXiv:2612.41114v1 Eq. (2), (7), (35)-(36): full odd folds have identical
 * first-order residuals and their Richardson quadratic difference for k>=2
 * equals one eighth of the local-minus-global three-fold coefficient.
 */
export function evaluatePauliFoldingStudy(request: PauliFoldingRequest): PauliFoldingReport {
  const { contextId, initialBasis, rotations, observables, p, order } = request;
  const n = initialBasis.length,
    dimension = 4 ** n;
  const maxWork = request.maxWork ?? HARD_WORK;
  const suppliedPlacement: unknown = request.noisePlacement;
  if (
    suppliedPlacement !== undefined &&
    suppliedPlacement !== 'post' &&
    suppliedPlacement !== 'symmetric-half-strength'
  )
    throw new RangeError('Invalid Pauli folding noise placement');
  const noisePlacement = request.noisePlacement ?? 'post';
  const symmetric = noisePlacement === 'symmetric-half-strength';
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    n < 1 ||
    n > 8 ||
    !/^[01]+$/.test(initialBasis) ||
    !Number.isFinite(p) ||
    p < 0 ||
    p > 1 ||
    ![1, 2, 3, 4].includes(order) ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > HARD_WORK ||
    rotations.length < 1 ||
    rotations.length > 256 ||
    observables.length < 1 ||
    observables.length > 256
  )
    throw new RangeError('Invalid Pauli folding context or work budget');
  let faultCount = 0,
    termCount = 0;
  for (const gate of rotations) {
    if (!Number.isFinite(gate.angle) || gate.faults.length > 64)
      throw new RangeError('Invalid rotation or fault list');
    faultCount += gate.faults.length;
    encode(gate.pauli, n);
    let total = 0;
    const unique = new Set<string>();
    for (const fault of gate.faults) {
      encode(fault.pauli, n);
      if (
        unique.has(fault.pauli) ||
        !Number.isFinite(fault.rate) ||
        fault.rate < 0 ||
        fault.rate > 1
      )
        throw new RangeError('Invalid or duplicate Pauli fault');
      unique.add(fault.pauli);
      total += fault.rate;
    }
    if (total > 1) throw new RangeError('Pauli fault rates exceed one');
  }
  const ids = new Set<string>();
  for (const observable of observables) {
    if (
      typeof observable.id !== 'string' ||
      !observable.id.trim() ||
      ids.has(observable.id) ||
      observable.terms.length < 1 ||
      observable.terms.length > 256
    )
      throw new RangeError('Invalid or duplicate observable');
    ids.add(observable.id);
    const unique = new Set<string>();
    for (const term of observable.terms) {
      encode(term.pauli, n);
      if (unique.has(term.pauli) || !Number.isFinite(term.weight) || Math.abs(term.weight) > 1e12)
        throw new RangeError('Invalid or duplicate observable term');
      unique.add(term.pauli);
    }
    termCount += observable.terms.length;
  }
  // Count mapping/fault word visits, four-vector gate updates, and observable reads.
  const workUnits =
    dimension *
      ((rotations.length + faultCount) * n +
        (symmetric ? 16 : 8) * rotations.length * (order + 1) ** 2 +
        n) +
    2 * (order + 1) * termCount;
  if (!Number.isSafeInteger(workUnits) || workUnits > maxWork)
    throw new RangeError('Pauli folding work budget exceeded');
  const gates: Gate[] = rotations.map((gate) => {
    const word = encode(gate.pauli, n);
    const faults = gate.faults.map((f) => ({ word: encode(f.pauli, n), rate: f.rate }));
    const partner = new Uint32Array(dimension),
      sign = new Int8Array(dimension),
      slope = new Float64Array(dimension);
    for (let q = 0; q < dimension; q++) {
      const phase = productPhase(word, q, n);
      if (phase & 1) {
        partner[q] = word ^ q;
        sign[q] = phase === 1 ? -1 : 1;
      } else partner[q] = q;
      let anti = 0;
      for (const f of faults) if (productPhase(f.word, q, n) & 1) anti += f.rate;
      slope[q] = -2 * anti;
    }
    return { partner, sign, slope, cos: Math.cos(gate.angle), sin: Math.sin(gate.angle) };
  });
  const start = new Float64Array(dimension);
  for (let q = 0; q < dimension; q++) {
    let v = 1;
    for (let j = 0; j < n; j++) {
      const d = (q >>> (2 * j)) & 3;
      if (d === 1 || d === 2) {
        v = 0;
        break;
      }
      if (d === 3 && initialBasis[j] === '1') v = -v;
    }
    start[q] = v;
  }
  function execute(s: number, global: boolean): State {
    let a: State = {
      zero: start.slice(),
      first: new Float64Array(dimension),
      second: new Float64Array(dimension),
      finite: start.slice(),
    };
    let b: State = {
      zero: new Float64Array(dimension),
      first: new Float64Array(dimension),
      second: new Float64Array(dimension),
      finite: new Float64Array(dimension),
    };
    function visit(gate: Gate, inverse: boolean) {
      const sin = inverse ? -gate.sin : gate.sin;
      if (symmetric) {
        for (let q = 0; q < dimension; q++) {
          const d = gate.slope[q]! / 2;
          a.second[q] = a.second[q]! + d * a.first[q]!;
          a.first[q] = a.first[q]! + d * a.zero[q]!;
          a.finite[q] = a.finite[q]! * (1 + d * p);
        }
      }
      for (let q = 0; q < dimension; q++) {
        const z = gate.sign[q]!,
          r = gate.partner[q]!,
          c = z === 0 ? 1 : gate.cos,
          t = z * sin,
          d = gate.slope[q]! * (symmetric ? 0.5 : 1);
        const v0 = c * a.zero[q]! + t * a.zero[r]!,
          v1 = c * a.first[q]! + t * a.first[r]!;
        const v2 = c * a.second[q]! + t * a.second[r]!,
          v = c * a.finite[q]! + t * a.finite[r]!;
        b.zero[q] = v0;
        b.first[q] = v1 + d * v0;
        b.second[q] = v2 + d * v1;
        b.finite[q] = (1 + d * p) * v;
      }
      [a, b] = [b, a];
    }
    if (global) {
      for (let pass = 0; pass < s; pass++) {
        if (pass % 2 === 0) for (const gate of gates) visit(gate, false);
        else for (let g = gates.length - 1; g >= 0; g--) visit(gates[g]!, true);
      }
    } else
      for (const gate of gates) for (let pass = 0; pass < s; pass++) visit(gate, pass % 2 === 1);
    return a;
  }
  const factors = Array.from({ length: order + 1 }, (_, i) => 2 * i + 1),
    weights = richardson(factors);
  const local = factors.map((s) => execute(s, false)),
    global = factors.map((s) => execute(s, true));
  function metrics(terms: ReadonlyArray<{ index: number; weight: number }>): FoldMetrics {
    const project = (a: Float64Array) => terms.reduce((sum, t) => sum + t.weight * a[t.index]!, 0);
    const ideal = project(local[0]!.zero);
    const weighted = (states: readonly State[], key: keyof State) =>
      states.reduce((sum, s, j) => sum + weights[j]! * project(s[key]), 0);
    const bias = (states: readonly State[]) =>
      states.reduce((sum, s, j) => sum + weights[j]! * (project(s.finite) - project(s.zero)), 0);
    const localBias = bias(local),
      globalBias = bias(global);
    return {
      ideal,
      localNodeMeans: local.map((state) => project(state.finite)),
      globalNodeMeans: global.map((state) => project(state.finite)),
      localEstimate: ideal + localBias,
      globalEstimate: ideal + globalBias,
      localBias,
      globalBias,
      localLinearResidual: weighted(local, 'first'),
      globalLinearResidual: weighted(global, 'first'),
      localQuadraticResidual: weighted(local, 'second'),
      globalQuadraticResidual: weighted(global, 'second'),
      foldingSusceptibility: (project(local[1]!.second) - project(global[1]!.second)) / 8,
    };
  }
  const results = observables.map((o) => {
    const terms = o.terms.map((t) => ({ ...t, index: encode(t.pauli, n) }));
    const aggregate = metrics(terms);
    const reports = terms.map((t) => ({ ...metrics([t]), pauli: t.pauli, weight: t.weight }));
    const tol =
      Number.EPSILON * 128 * Math.max(1, ...terms.map((t) => Math.abs(t.weight))) * workUnits;
    return {
      id: o.id,
      ...aggregate,
      terms: reports,
      aggregateMasksWorsenedTerm:
        Math.abs(aggregate.globalBias) + tol < Math.abs(aggregate.localBias) &&
        reports.some((t) => Math.abs(t.globalBias) > Math.abs(t.localBias) + tol),
    };
  });
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        initialBasis,
        noisePlacement,
        p,
        order,
        rotations: rotations.map((g) => ({
          pauli: g.pauli,
          angle: g.angle,
          faults: g.faults.map((f) => ({ pauli: f.pauli, rate: f.rate })),
        })),
        observables: observables.map((o) => ({
          id: o.id,
          terms: o.terms.map((t) => ({ pauli: t.pauli, weight: t.weight })),
        })),
      }),
    )
    .digest('hex');
  return { modelDigest, noisePlacement, order, factors, weights, p, workUnits, results };
}
