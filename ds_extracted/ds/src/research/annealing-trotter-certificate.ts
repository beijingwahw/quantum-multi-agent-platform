import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { SubspaceModel } from '../core/subspace-optimizer.js';
export interface AnnealingTrotterOptions {
  readonly tau: number;
  readonly steps: number;
  readonly targetOperatorError: number;
  readonly maxWork?: number;
  readonly maxIntegerBits?: number;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
function prepare(energies: Readonly<Float64Array>, o: AnnealingTrotterOptions) {
  const work = o.maxWork ?? 20_000_000,
    bits = o.maxIntegerBits ?? 4096;
  if (
    !Number.isSafeInteger(work) ||
    work < 1 ||
    work > 20_000_000 ||
    !Number.isSafeInteger(o.steps) ||
    o.steps < 1 ||
    !Number.isFinite(o.tau) ||
    o.tau <= 0 ||
    !Number.isFinite(o.targetOperatorError) ||
    o.targetOperatorError <= 0 ||
    o.targetOperatorError > 2 ||
    energies.length < 1 ||
    energies.length > 2 ** 20 ||
    energies.length > work
  )
    throw new RangeError('Invalid bounded annealing Trotter context');
  const A = boundedComplexRational(bits),
    units: bigint[] = [],
    hash = createHash('sha256').update('normalized-basis-spectrum-v1\n');
  let lo: bigint | null = null,
    hi: bigint | null = null;
  for (const e of energies) {
    const u = exactBinary64Units(e);
    units.push(u);
    hash.update(u.toString() + '\n');
    if (lo === null || u < lo) lo = u;
    if (hi === null || u > hi) hi = u;
  }
  if (lo === null || hi === null) throw new RangeError('Empty spectrum');
  const unit = 1n << 1074n;
  return { A, units, span: hi - lo, unit, work, spectrumDigest: hash.digest('hex') };
}
/** Global operator-norm bound up to a scalar phase for a right-endpoint
 * discretization of H(s)=(1-s)Σ M_i+s C followed by first-order product
 * splitting. Exact finite sums and unitary commutator bounds avoid confusing
 * per-step O(dt²) with the total O(1/steps) discrepancy. */
function budget(
  p: ReturnType<typeof prepare>,
  o: AnnealingTrotterOptions,
  mixerNorm: bigint,
  costComm: bigint,
  mixerComm: bigint,
  method: string,
  modelDigest: string,
) {
  const { f, add, sub, mul, scale } = p.A,
    cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    T = f(exactBinary64Units(o.tau), p.unit),
    S = BigInt(o.steps),
    target = f(exactBinary64Units(o.targetOperatorError), p.unit);
  const cNorm = f(p.span, 2n * p.unit),
    mNorm = f(mixerNorm),
    cComm = f(costComm, p.unit),
    mComm = f(mixerComm),
    T2 = mul(T, T),
    slope = add(cNorm, mNorm);
  // Endpoint-constant Hamiltonian error via Duhamel; cost scalar centering removes irrelevant phase.
  const time = scale(mul(T, slope), 1n, 2n * S);
  // Σ s_k(1-s_k)=(S²-1)/(6S), Σ (1-s_k)²=(S-1)(2S-1)/(6S).
  const splitCost = scale(mul(T2, cComm), S * S - 1n, 12n * S * S * S),
    splitMixer = scale(mul(T2, mComm), (S - 1n) * (2n * S - 1n), 12n * S * S * S),
    uncapped = add(time, add(splitCost, splitMixer)),
    two = f(2n),
    bound = cmp(uncapped, two) > 0n ? two : uncapped;
  const monotoneCoefficient = add(
    scale(mul(T, slope), 1n, 2n),
    add(scale(mul(T2, cComm), 1n, 12n), scale(mul(T2, mComm), 1n, 6n)),
  );
  const numerator = monotoneCoefficient.n * target.d,
    denominator = monotoneCoefficient.d * target.n;
  const sufficient = (numerator + denominator - 1n) / denominator || 1n;
  const overlap = sub(f(1n), scale(mul(bound, bound), 1n, 2n)),
    fidelity = overlap.n <= 0n ? f(0n) : mul(overlap, overlap);
  return {
    modelDigest,
    spectrumDigest: p.spectrumDigest,
    steps: o.steps,
    tau: ser(T),
    mixerNormUpper: ser(mNorm),
    centeredCostNormUpper: ser(cNorm),
    aggregateMixerCostCommutatorNormUpper: ser(cComm),
    sumMixerPairCommutatorNormUpper: ser(mComm),
    mixerPairBoundMethod: method,
    rightEndpointTimeErrorUpper: ser(time),
    globalCostSplittingErrorUpper: ser(splitCost),
    globalMixerSplittingErrorUpper: ser(splitMixer),
    uncappedOperatorErrorUpper: ser(uncapped),
    operatorErrorUpper: ser(bound),
    targetOperatorError: ser(target),
    meetsOperatorErrorBudget: cmp(bound, target) <= 0n,
    worstPureInputFidelityLowerUpToGlobalPhase: ser(fidelity),
    minimumSufficientStepsFromMonotoneEnvelope: sufficient.toString(),
    sufficientStepsFitsSafeInteger: sufficient <= BigInt(Number.MAX_SAFE_INTEGER),
    idealContinuousPathOnly: true,
    floatingPointKernelRoundingCertified: false,
    adiabaticGroundStateCertified: false,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
/** Exact row-sum bound on the hypercube mixer commutator. X_i commute. */
export function certifyFullspaceAnnealingTrotter(
  nqubits: number,
  normalizedEnergies: Readonly<Float64Array>,
  o: AnnealingTrotterOptions,
) {
  if (
    !Number.isSafeInteger(nqubits) ||
    nqubits < 1 ||
    nqubits > 20 ||
    2 ** nqubits !== normalizedEnergies.length
  )
    throw new RangeError('Invalid fullspace annealing certificate basis');
  const p = prepare(normalizedEnergies, o);
  if (normalizedEnergies.length * (nqubits + 1) > p.work)
    throw new RangeError('Fullspace annealing certificate work bound exceeded');
  let comm = 0n;
  for (let k = 0; k < p.units.length; k++) {
    let row = 0n;
    for (let q = 0; q < nqubits; q++) row += abs(p.units[k ^ (1 << q)]! - p.units[k]!);
    comm = max(comm, row);
  }
  const digest = createHash('sha256')
    .update(JSON.stringify({ spectrum: p.spectrumDigest, mixer: 'transverse-X', nqubits }))
    .digest('hex');
  return budget(p, o, BigInt(nqubits), comm, 0n, 'commuting-transverse-x', digest);
}
/** Exact commutator bound from compact clique fibers, no dense cost matrix.
 * Mixer-pair commutators use exact row sums for bounded small bases, otherwise
 * use the generic 2||M_i||||M_j|| bound. */
export function certifySubspaceAnnealingTrotter(
  model: SubspaceModel,
  normalizedEnergies: Readonly<Float64Array>,
  o: AnnealingTrotterOptions,
) {
  if (model.dimension !== normalizedEnergies.length || model.dimension < 1)
    throw new RangeError('Invalid subspace annealing certificate basis');
  const p = prepare(normalizedEnergies, o),
    d = model.dimension,
    g = model.mixers.length,
    lap = model.mixerHamiltonian === 'laplacian';
  if (d * (g + 1) * (2 + Math.ceil(Math.log2(d))) + g * g > p.work)
    throw new RangeError('Subspace annealing certificate work bound exceeded');
  const rowSum = Array<bigint>(d).fill(0n),
    norms: bigint[] = [];
  const mixerHash = createHash('sha256').update(lap ? 'laplacian\n' : 'negative-adjacency\n');
  let norm = 0n;
  for (const group of model.mixers) {
    if (group.order.length !== d || group.runs.length % 2 !== 0 || group.runs.length > d)
      throw new RangeError('Malformed certified mixer census');
    const seen = new Uint8Array(d);
    for (const s of group.order) {
      if (!Number.isSafeInteger(s) || s < 0 || s >= d || seen[s])
        throw new RangeError('Malformed certified mixer permutation');
      seen[s] = 1;
    }
    let end = 0,
      local = 0;
    for (let r = 0; r < group.runs.length; r += 2) {
      const a = group.runs[r]!,
        b = group.runs[r + 1]!,
        k = b - a;
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < end || k < 2 || b > d)
        throw new RangeError('Malformed certified mixer interval');
      end = b;
      local = Math.max(local, lap ? k : k - 1);
      const states = Array.from(group.order.subarray(a, b)).sort((x, y) =>
        p.units[x]! < p.units[y]! ? -1 : p.units[x]! > p.units[y]! ? 1 : x - y,
      );
      const total = states.reduce((sum, s) => sum + p.units[s]!, 0n);
      let prefix = 0n;
      for (let i = 0; i < k; i++) {
        const s = states[i]!,
          e = p.units[s]!;
        rowSum[s]! += total - 2n * prefix + BigInt(2 * i - k) * e;
        prefix += e;
      }
      mixerHash.update(JSON.stringify([a, b, ...Array.from(group.order.subarray(a, b))]) + '\n');
    }
    mixerHash.update('group-end\n');
    norms.push(BigInt(local));
    norm += BigInt(local);
  }
  const comm = rowSum.reduce(max, 0n);
  let pair = 0n,
    method = 'norm-product';
  const denseWork = g * (g - 1) * d * d * d;
  if (
    d <= 128 &&
    g * d * d + denseWork + d * (g + 1) * (2 + Math.ceil(Math.log2(d))) + g * g <= p.work
  ) {
    method = 'exact-entry-row-sum';
    const matrices = model.mixers.map((group) => {
      const a = new Int32Array(d * d);
      for (let r = 0; r < group.runs.length; r += 2) {
        const lo = group.runs[r]!,
          hi = group.runs[r + 1]!;
        for (let i = lo; i < hi; i++) {
          const v = group.order[i]!;
          if (lap) a[v * d + v] = hi - lo - 1;
          for (let j = lo; j < hi; j++) if (i !== j) a[v * d + group.order[j]!] = -1;
        }
      }
      return a;
    });
    for (let i = 0; i < g; i++)
      for (let j = i + 1; j < g; j++) {
        const a = matrices[i]!,
          b = matrices[j]!;
        let upper = 0;
        for (let x = 0; x < d; x++) {
          let row = 0;
          for (let y = 0; y < d; y++) {
            let v = 0;
            for (let z = 0; z < d; z++)
              v += a[x * d + z]! * b[z * d + y]! - b[x * d + z]! * a[z * d + y]!;
            row += Math.abs(v);
          }
          upper = Math.max(upper, row);
        }
        pair += BigInt(upper);
      }
  } else
    for (let i = 0; i < g; i++) for (let j = i + 1; j < g; j++) pair += 2n * norms[i]! * norms[j]!;
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        spectrum: p.spectrumDigest,
        mixer: mixerHash.digest('hex'),
        dimension: d,
        groups: g,
      }),
    )
    .digest('hex');
  return budget(p, o, norm, comm, pair, method, digest);
}

export type AnnealingTrotterCertificate = ReturnType<typeof certifyFullspaceAnnealingTrotter>;
