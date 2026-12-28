/** Exact bounded check-Hamiltonian references and finite-shot LR-QAOA evidence. */
import { createHash } from 'node:crypto';
export interface ParityHamiltonianTerm {
  readonly id: string;
  /** Binary support, coordinate zero first; all-zero support is a constant. */
  readonly support: string;
  readonly coefficient: number;
}
export interface ParityHamiltonianRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly terms: readonly ParityHamiltonianTerm[];
  readonly maxSyndromes?: number;
}
export interface ParityHamiltonianReference {
  readonly modelDigest: string;
  readonly rank: number;
  readonly syndromeCount: string;
  readonly status: 'complete' | 'budget-exhausted';
  readonly energyMin: number | null;
  readonly energyMax: number | null;
  readonly minBits: string | null;
  readonly maxBits: string | null;
  readonly optimalSyndromes: number | null;
  readonly uniformEnergyMean: number;
  readonly uniformEnergyVarianceNumerator: string;
  readonly uniformApproximationRatio: number | null;
  readonly uniformSuccessProbability: number | null;
  readonly quantumAdvantageClaimAllowed: false;
}
export interface ParityShotHistogramArtifact {
  readonly modelDigest: string;
  readonly basis: 'Z' | 'X';
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly outcomes: ReadonlyArray<{ readonly bits: string; readonly count: number }>;
}
export interface ParityShotEvidence {
  readonly modelDigest: string;
  readonly basis: 'Z' | 'X';
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly shots: number;
  readonly meanEnergy: number;
  readonly approximationRatio: number | null;
  readonly ratioInterval: readonly [number, number] | null;
  readonly optimalRate: number | null;
  readonly uniformRatio: number | null;
  readonly overlap: number | null;
  readonly overlapInterval: readonly [number, number] | null;
  readonly alpha: number;
  readonly quantumAdvantageClaimAllowed: false;
}
const MAX_WORK = 5_000_000;
function bitsToMask(bits: string, n: number): bigint {
  if (typeof bits !== 'string' || bits.length !== n || !/^[01]+$/.test(bits))
    throw new RangeError('Invalid parity bitstring');
  let m = 0n;
  for (let i = 0; i < n; i++) if (bits[i] === '1') m |= 1n << BigInt(i);
  return m;
}
function maskToBits(m: bigint, n: number): string {
  return Array.from({ length: n }, (_, i) => (m & (1n << BigInt(i)) ? '1' : '0')).join('');
}
function odd(x: bigint): boolean {
  let parity = false;
  while (x !== 0n) {
    parity = !parity;
    x &= x - 1n;
  }
  return parity;
}
function prepare(q: ParityHamiltonianRequest) {
  const n = q.qubits,
    m = q.terms.length,
    max = q.maxSyndromes ?? 65536;
  if (
    typeof q.contextId !== 'string' ||
    !q.contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    m < 1 ||
    m > 512 ||
    !Number.isSafeInteger(max) ||
    max < 1 ||
    max > 1_000_000
  )
    throw new RangeError('Invalid bounded parity Hamiltonian');
  let totalAbs = 0n,
    constant = 0;
  const ids = new Set<string>(),
    groups = new Map<bigint, bigint>();
  const terms = q.terms.map((t) => {
    if (
      typeof t.id !== 'string' ||
      !t.id.trim() ||
      ids.has(t.id) ||
      !Number.isSafeInteger(t.coefficient) ||
      t.coefficient === 0
    )
      throw new RangeError('Invalid or duplicate parity Hamiltonian term');
    ids.add(t.id);
    const mask = bitsToMask(t.support, n),
      c = BigInt(t.coefficient);
    totalAbs += c < 0n ? -c : c;
    if (mask === 0n) constant += t.coefficient;
    else groups.set(mask, (groups.get(mask) ?? 0n) + c);
    return { mask, coefficient: t.coefficient, id: t.id, support: t.support };
  });
  if (totalAbs * 2n > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Parity Hamiltonian energy span exceeds safe integer');
  let variance = 0n;
  for (const c of groups.values()) variance += c * c;
  const columns = Array.from({ length: n }, (_, i) =>
    terms.reduce((v, t, j) => (t.mask & (1n << BigInt(i)) ? v | (1n << BigInt(j)) : v), 0n),
  );
  const pivots = new Map<number, { syndrome: bigint; input: bigint }>();
  for (let i = 0; i < n; i++) {
    let syndrome = columns[i]!,
      input = 1n << BigInt(i);
    while (syndrome !== 0n) {
      const pivot = syndrome.toString(2).length - 1,
        prev = pivots.get(pivot);
      if (!prev) {
        pivots.set(pivot, { syndrome, input });
        break;
      }
      syndrome ^= prev.syndrome;
      input ^= prev.input;
    }
  }
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId: q.contextId,
        qubits: n,
        terms: terms.map((t) => [t.id, t.support, t.coefficient]),
      }),
    )
    .digest('hex');
  return { n, m, terms, max, constant, variance, basis: [...pivots.values()], modelDigest };
}
type Prepared = ReturnType<typeof prepare>;
function bitEnergy(p: Prepared, x: bigint): number {
  let e = 0;
  for (const t of p.terms) e += odd(t.mask & x) ? -t.coefficient : t.coefficient;
  return e;
}
function syndromeEnergy(p: Prepared, s: bigint): number {
  let e = 0;
  for (let i = 0; i < p.m; i++)
    e += s & (1n << BigInt(i)) ? -p.terms[i]!.coefficient : p.terms[i]!.coefficient;
  return e;
}
/** The map x -> Hx is linear over GF(2). Its rank-r image has exactly
 * 2^r uniformly likely syndromes under uniform data bits, each with
 * 2^(n-r) preimages. Thus a dependent, frustrated parity model need
 * not have uniform ratio 1/2. Uniform energy variance is exact by
 * orthogonality of distinct parity characters (combine duplicate rows).
 */
export function certifyParityHamiltonian(q: ParityHamiltonianRequest): ParityHamiltonianReference {
  const p = prepare(q),
    rank = p.basis.length,
    count = 1n << BigInt(rank);
  const common = {
    modelDigest: p.modelDigest,
    rank,
    syndromeCount: count.toString(),
    uniformEnergyMean: p.constant,
    uniformEnergyVarianceNumerator: p.variance.toString(),
    quantumAdvantageClaimAllowed: false as const,
  };
  if (count > BigInt(p.max) || count * BigInt(p.m) > BigInt(MAX_WORK))
    return {
      ...common,
      status: 'budget-exhausted',
      energyMin: null,
      energyMax: null,
      minBits: null,
      maxBits: null,
      optimalSyndromes: null,
      uniformApproximationRatio: null,
      uniformSuccessProbability: null,
    };
  const states = Number(count);
  let min = Infinity,
    max = -Infinity,
    minInput = 0n,
    maxInput = 0n,
    syndrome = 0n,
    input = 0n,
    optimal = 0;
  for (let s = 0; s < states; s++) {
    if (s !== 0) {
      const bit = 31 - Math.clz32(s & -s),
        v = p.basis[bit]!;
      syndrome ^= v.syndrome;
      input ^= v.input;
    }
    const e = syndromeEnergy(p, syndrome);
    if (e < min) {
      min = e;
      minInput = input;
      optimal = 1;
    } else if (e === min) optimal++;
    if (e > max) {
      max = e;
      maxInput = input;
    }
  }
  if (bitEnergy(p, minInput) !== min || bitEnergy(p, maxInput) !== max)
    throw new Error('Parity witness mismatch');
  return {
    ...common,
    status: 'complete',
    energyMin: min,
    energyMax: max,
    minBits: maskToBits(minInput, p.n),
    maxBits: maskToBits(maxInput, p.n),
    optimalSyndromes: optimal,
    uniformApproximationRatio: min === max ? null : (max - p.constant) / (max - min),
    uniformSuccessProbability: optimal / states,
  };
}
/** Individual shots are the independent sampling units; no independence of
 * parity checks within a shot is assumed. The exact uniform limit and energy
 * extrema are recomputed from the model. No inferred single-gate error rate
 * or hardware/QEC logical-failure claim is made.
 */
export function evaluateParityShotEvidence(
  q: ParityHamiltonianRequest,
  artifact: ParityShotHistogramArtifact,
  alpha = 0.05,
  idealRatio?: number,
): ParityShotEvidence {
  const p = prepare(q),
    ref = certifyParityHamiltonian(q);
  const origin: unknown = artifact.evidenceOrigin,
    basis: unknown = artifact.basis;
  if (
    artifact.modelDigest !== p.modelDigest ||
    (basis !== 'X' && basis !== 'Z') ||
    (origin !== 'measured' && origin !== 'simulated' && origin !== 'synthetic') ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    alpha >= 1 ||
    (idealRatio !== undefined &&
      (!Number.isFinite(idealRatio) || idealRatio < 0 || idealRatio > 1)) ||
    artifact.outcomes.length < 1 ||
    artifact.outcomes.length > 100000 ||
    artifact.outcomes.length * p.m * p.n > MAX_WORK
  )
    throw new RangeError('Invalid parity shot evidence context or work budget');
  let total = 0n,
    energySum = 0n,
    optimal = 0n;
  const seen = new Set<string>();
  for (const r of artifact.outcomes) {
    if (seen.has(r.bits) || !Number.isSafeInteger(r.count) || r.count < 0)
      throw new RangeError('Invalid or duplicate parity histogram row');
    seen.add(r.bits);
    const e = bitEnergy(p, bitsToMask(r.bits, p.n)),
      c = BigInt(r.count);
    total += c;
    energySum += BigInt(e) * c;
    if (ref.energyMin !== null && e === ref.energyMin) optimal += c;
  }
  if (total === 0n || total > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Invalid parity shot total');
  const shots = Number(total),
    meanEnergy = Number(energySum) / shots;
  let approximationRatio: number | null = null,
    ratioInterval: [number, number] | null = null,
    overlap: number | null = null,
    overlapInterval: [number, number] | null = null;
  if (ref.energyMin !== null && ref.energyMax !== null && ref.energyMax !== ref.energyMin) {
    approximationRatio =
      Number(BigInt(ref.energyMax) * total - energySum) /
      Number(BigInt(ref.energyMax - ref.energyMin) * total);
    const radius = Math.sqrt((Math.log(2) - Math.log(alpha)) / (2 * shots));
    ratioInterval = [
      Math.max(0, approximationRatio - radius),
      Math.min(1, approximationRatio + radius),
    ];
    const uniform = ref.uniformApproximationRatio!;
    if (idealRatio !== undefined && idealRatio - uniform >= 1e-12) {
      const den = idealRatio - uniform;
      overlap = (approximationRatio - uniform) / den;
      overlapInterval = [(ratioInterval[0] - uniform) / den, (ratioInterval[1] - uniform) / den];
    }
  }
  return {
    modelDigest: p.modelDigest,
    basis: artifact.basis,
    evidenceOrigin: artifact.evidenceOrigin,
    shots,
    meanEnergy,
    approximationRatio,
    ratioInterval,
    optimalRate: ref.energyMin === null ? null : Number(optimal) / shots,
    uniformRatio: ref.uniformApproximationRatio,
    overlap,
    overlapInterval,
    alpha,
    quantumAdvantageClaimAllowed: false,
  };
}

export interface ParityLrQaoaRequest {
  readonly model: ParityHamiltonianRequest;
  readonly layers: number;
  readonly deltaGamma: number;
  readonly deltaBeta: number;
  /** Mixer H_B = sign * sum X. The default -1 has |+> as ground state. */
  readonly mixerSign?: 1 | -1;
  readonly costImplementation: 'direct' | 'mcm';
  readonly maxWork?: number;
}
export interface ParityLrQaoaReport {
  readonly modelDigest: string;
  readonly protocolDigest: string;
  readonly costImplementation: 'direct' | 'mcm';
  readonly layers: number;
  readonly mixerSign: 1 | -1;
  readonly gammas: readonly number[];
  readonly betas: readonly number[];
  readonly probabilities: readonly number[];
  readonly norm: number;
  readonly meanEnergy: number;
  readonly approximationRatio: number | null;
  readonly optimalProbability: number | null;
  readonly directTwoQubitGates: number;
  readonly mcmTwoQubitGates: number;
  readonly mcmMeasurements: number;
  readonly maxBranchDifference: number;
  readonly maxBranchProbabilityDeviation: number;
  readonly quantumAdvantageClaimAllowed: false;
}
/** Canonical logical protocol digest; excludes the direct/MCM implementation
 * so equivalent realizations can be compared, but includes the measurement basis.
 */
export function parityLrQaoaProtocolDigest(
  model: ParityHamiltonianRequest,
  layers: number,
  deltaGamma: number,
  deltaBeta: number,
  mixerSign: 1 | -1,
  basis: 'Z' | 'X',
): string {
  const p = prepare(model),
    declaredSign: unknown = mixerSign,
    declaredBasis: unknown = basis;
  if (
    !Number.isSafeInteger(layers) ||
    layers < 1 ||
    layers > 32 ||
    !Number.isFinite(deltaGamma) ||
    !Number.isFinite(deltaBeta) ||
    (declaredSign !== 1 && declaredSign !== -1) ||
    (declaredBasis !== 'Z' && declaredBasis !== 'X')
  )
    throw new RangeError('Invalid parity LR-QAOA logical protocol');
  return createHash('sha256')
    .update(
      JSON.stringify({
        modelDigest: p.modelDigest,
        layers,
        deltaGamma,
        deltaBeta,
        mixerSign,
        basis,
        angleConvention: 'linear-ramp-l-over-p',
      }),
    )
    .digest('hex');
}
function applyComplexPhase(re: Float64Array, im: Float64Array, i: number, angle: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    a = re[i]!,
    b = im[i]!;
  re[i] = c * a - s * b;
  im[i] = s * a + c * b;
}
/** Small noiseless LR-QAOA diagnostic; explicit ancilla CNOT/RZ/H/MCM
 * and classical parity correction branches are both evaluated for each
 * cost term. The branch equality is a numerical semantic cross-check,
 * not a formal floating-point proof or a device-level performance result.
 */
export function simulateParityLrQaoa(request: ParityLrQaoaRequest): ParityLrQaoaReport {
  const p = prepare(request.model),
    { layers, deltaGamma, deltaBeta } = request,
    sign = request.mixerSign ?? -1,
    maxWork = request.maxWork ?? MAX_WORK;
  const impl: unknown = request.costImplementation,
    declaredSign: unknown = sign;
  if (
    p.n > 14 ||
    !Number.isSafeInteger(layers) ||
    layers < 1 ||
    layers > 32 ||
    !Number.isFinite(deltaGamma) ||
    !Number.isFinite(deltaBeta) ||
    (declaredSign !== 1 && declaredSign !== -1) ||
    (impl !== 'direct' && impl !== 'mcm') ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > MAX_WORK
  )
    throw new RangeError('Invalid bounded parity LR-QAOA request');
  const dim = 2 ** p.n,
    masks = p.terms.map((t) => Number(t.mask)),
    supports = p.terms.map((t) =>
      Array.from({ length: p.n }, (_, i) => i).filter((i) => t.mask & (1n << BigInt(i))),
    );
  const weight = supports.reduce((sum, s) => sum + s.length, 0),
    nonempty = supports.filter((s) => s.length > 0).length;
  // Work budget counts state passes, including both physical ancilla branches.
  if (
    layers * dim * (p.n + p.m * p.n + (impl === 'mcm' ? 4 * p.m + weight : 0)) + dim * p.m * p.n >
    maxWork
  )
    throw new RangeError('Parity LR-QAOA work budget exceeded');
  if (!Number.isFinite(deltaGamma * p.terms.reduce((sum, t) => sum + Math.abs(t.coefficient), 0)))
    throw new RangeError('Nonfinite parity cost angle');
  const ref = certifyParityHamiltonian(request.model),
    re = new Float64Array(dim).fill(1 / Math.sqrt(dim)),
    im = new Float64Array(dim);
  // Ancilla index is the high bit: CNOT from each data support to ancilla.
  const ar = new Float64Array(2 * dim),
    ai = new Float64Array(2 * dim),
    gammas: number[] = [],
    betas: number[] = [];
  let maxBranchDifference = 0,
    maxBranchProbabilityDeviation = 0;
  for (let l = 1; l <= layers; l++) {
    const gamma = deltaGamma * (l / layers),
      beta = deltaBeta * ((layers + 1 - l) / layers);
    gammas.push(gamma);
    betas.push(beta);
    if (impl === 'direct') {
      for (let x = 0; x < dim; x++) applyComplexPhase(re, im, x, -gamma * bitEnergy(p, BigInt(x)));
    } else {
      for (let j = 0; j < p.m; j++) {
        const angle = gamma * p.terms[j]!.coefficient,
          support = supports[j]!;
        if (support.length === 0) {
          for (let x = 0; x < dim; x++) applyComplexPhase(re, im, x, -angle);
          continue;
        }
        ar.fill(0);
        ai.fill(0);
        ar.set(re);
        ai.set(im);
        for (const q of support) {
          const mask = 1 << q;
          for (let x = 0; x < dim; x++)
            if (x & mask) {
              const u = ar[x]!,
                v = ai[x]!;
              ar[x] = ar[x + dim]!;
              ai[x] = ai[x + dim]!;
              ar[x + dim] = u;
              ai[x + dim] = v;
            }
        }
        for (let i = 0; i < 2 * dim; i++) applyComplexPhase(ar, ai, i, i < dim ? -angle : angle);
        // H on the ancilla, then conditionally apply the Pauli parity phase
        // to the data for measurement outcome 1. Both normalized branches
        // must have probability 1/2 and match as data states.
        let p0 = 0,
          p1 = 0;
        for (let x = 0; x < dim; x++) {
          const a = ar[x]!,
            b = ai[x]!,
            c = ar[x + dim]!,
            d = ai[x + dim]!;
          const r0 = (a + c) * Math.SQRT1_2,
            i0 = (b + d) * Math.SQRT1_2;
          const correction = odd(BigInt(x & masks[j]!)) ? -1 : 1;
          const r1 = correction * (a - c) * Math.SQRT1_2,
            i1 = correction * (b - d) * Math.SQRT1_2;
          p0 += r0 * r0 + i0 * i0;
          p1 += r1 * r1 + i1 * i1;
          maxBranchDifference = Math.max(maxBranchDifference, Math.abs(r0 - r1), Math.abs(i0 - i1));
          re[x] = r0 * Math.SQRT2;
          im[x] = i0 * Math.SQRT2;
        }
        maxBranchProbabilityDeviation = Math.max(
          maxBranchProbabilityDeviation,
          Math.abs(p0 - 0.5),
          Math.abs(p1 - 0.5),
        );
      }
    }
    const c = Math.cos(sign * beta),
      s = Math.sin(sign * beta);
    for (let q = 0; q < p.n; q++) {
      const mask = 1 << q;
      for (let i = 0; i < dim; i++)
        if (!(i & mask)) {
          const j = i | mask,
            a = re[i]!,
            b = im[i]!,
            u = re[j]!,
            v = im[j]!;
          re[i] = c * a + s * v;
          im[i] = c * b - s * u;
          re[j] = c * u + s * b;
          im[j] = c * v - s * a;
        }
    }
  }
  let norm = 0,
    meanEnergy = 0,
    optimalProbability = 0;
  const probabilities = Array.from({ length: dim }, (_, i) => {
    const probability = re[i]! ** 2 + im[i]! ** 2,
      e = bitEnergy(p, BigInt(i));
    norm += probability;
    meanEnergy += probability * e;
    if (e === ref.energyMin) optimalProbability += probability;
    return probability;
  });
  if (
    !Number.isFinite(norm) ||
    Math.abs(norm - 1) > 1e-9 ||
    maxBranchDifference > 1e-10 ||
    maxBranchProbabilityDeviation > 1e-9
  )
    throw new Error('Parity LR-QAOA normalized branch invariant failed');
  meanEnergy /= norm;
  optimalProbability /= norm;
  for (let i = 0; i < probabilities.length; i++) probabilities[i]! /= norm;
  let ratio: number | null = null;
  if (ref.energyMin !== null && ref.energyMax !== null && ref.energyMin !== ref.energyMax) {
    ratio = (ref.energyMax - meanEnergy) / (ref.energyMax - ref.energyMin);
    if (ratio < -1e-9 || ratio > 1 + 1e-9)
      throw new Error('Parity LR-QAOA mean outside proved energy range');
    ratio = Math.max(0, Math.min(1, ratio));
  }
  return {
    modelDigest: p.modelDigest,
    protocolDigest: parityLrQaoaProtocolDigest(
      request.model,
      layers,
      deltaGamma,
      deltaBeta,
      sign,
      'Z',
    ),
    costImplementation: request.costImplementation,
    layers,
    mixerSign: sign,
    gammas,
    betas,
    probabilities,
    norm,
    meanEnergy,
    approximationRatio: ratio,
    optimalProbability: ref.energyMin === null ? null : optimalProbability,
    directTwoQubitGates: 2 * layers * (weight - nonempty),
    mcmTwoQubitGates: layers * weight,
    mcmMeasurements: layers * nonempty,
    maxBranchDifference,
    maxBranchProbabilityDeviation,
    quantumAdvantageClaimAllowed: false,
  };
}

export interface ParityRankedArtifact extends ParityShotHistogramArtifact {
  /** Digest of identical logical benchmark (ramp, depth, mixer and measurement convention). */
  readonly protocolDigest: string;
  readonly executionId: string;
}
export interface ParityBenchmarkRanking {
  readonly modelDigest: string;
  readonly protocolDigest: string;
  readonly reference: ParityShotEvidence;
  readonly candidate: ParityShotEvidence;
  readonly difference: number | null;
  readonly differenceInterval: readonly [number, number] | null;
  readonly status: 'candidate-higher' | 'reference-higher' | 'inconclusive';
  readonly confidence: number;
  readonly equalShotBudget: true;
  readonly quantumAdvantageClaimAllowed: false;
}
/** Compare matched logical benchmark shot populations, not device calibrations
 * or inferred individual gate errors. Two two-sided Hoeffding intervals each
 * at failure alpha/2 give a simultaneous 1-alpha bound by the union bound.
 * Individual shots within each arm must be independent; no assumption of
 * independent check parities or independent arms is needed for that union.
 */
export function rankParityBenchmark(
  q: ParityHamiltonianRequest,
  reference: ParityRankedArtifact,
  candidate: ParityRankedArtifact,
  alpha = 0.05,
): ParityBenchmarkRanking {
  if (
    typeof reference.protocolDigest !== 'string' ||
    !reference.protocolDigest.trim() ||
    reference.protocolDigest !== candidate.protocolDigest ||
    typeof reference.executionId !== 'string' ||
    !reference.executionId.trim() ||
    typeof candidate.executionId !== 'string' ||
    !candidate.executionId.trim() ||
    reference.executionId === candidate.executionId ||
    reference.basis !== candidate.basis ||
    reference.evidenceOrigin !== candidate.evidenceOrigin ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    alpha >= 1 ||
    alpha / 2 === 0
  )
    throw new RangeError('Mismatched parity benchmark protocol or execution provenance');
  const a = evaluateParityShotEvidence(q, reference, alpha / 2),
    b = evaluateParityShotEvidence(q, candidate, alpha / 2);
  if (a.shots !== b.shots) throw new RangeError('Parity benchmark requires equal shot budgets');
  const difference =
    a.approximationRatio !== null && b.approximationRatio !== null
      ? b.approximationRatio - a.approximationRatio
      : null;
  const interval: [number, number] | null =
    a.ratioInterval !== null && b.ratioInterval !== null
      ? [b.ratioInterval[0] - a.ratioInterval[1], b.ratioInterval[1] - a.ratioInterval[0]]
      : null;
  return {
    modelDigest: a.modelDigest,
    protocolDigest: reference.protocolDigest,
    reference: a,
    candidate: b,
    difference,
    differenceInterval: interval,
    status:
      interval === null
        ? 'inconclusive'
        : interval[0] > 0
          ? 'candidate-higher'
          : interval[1] < 0
            ? 'reference-higher'
            : 'inconclusive',
    confidence: 1 - alpha,
    equalShotBudget: true,
    quantumAdvantageClaimAllowed: false,
  };
}
/** Equal-shot planning target: the simultaneous difference radius (sum of
 * per-arm radii) is at most the requested resolution. This is not a guarantee
 * that a particular noisy experiment will rank two devices. */
export function planParityRankingShots(resolution: number, alpha = 0.05): number | null {
  if (
    !Number.isFinite(resolution) ||
    resolution <= 0 ||
    resolution > 2 ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    alpha >= 1
  )
    throw new RangeError('Invalid parity ranking resolution or confidence');
  const shots = Math.ceil((2 * (Math.log(4) - Math.log(alpha))) / (resolution * resolution));
  return Number.isSafeInteger(shots) ? shots : null;
}

export interface ParityAncillaScheduleRequest {
  readonly model: ParityHamiltonianRequest;
  readonly ancillas: number;
  readonly cnotCycleTicks: number;
  readonly measurementResetTicks: number;
  readonly feedForwardTicks: number;
  readonly maxExactTransitions?: number;
}
export interface ParityAncillaBatch {
  readonly termIds: readonly string[];
  readonly cnotRounds: number;
  readonly startTick: number;
  readonly endTick: number;
}
export interface ParityAncillaScheduleReport {
  readonly modelDigest: string;
  readonly scheduleDigest: string;
  readonly batches: readonly ParityAncillaBatch[];
  readonly greedyBatchCount: number;
  readonly collisionLowerBound: number;
  readonly capacityLowerBound: number;
  readonly batchLowerBound: number;
  readonly batchCountProvedOptimal: boolean;
  readonly proof: 'lower-bound' | 'exhaustive' | 'unproved';
  readonly exactTransitions: number;
  readonly makespanTicks: number;
  readonly quantumAdvantageClaimAllowed: false;
}
function ancillaContext(q: ParityAncillaScheduleRequest) {
  const p = prepare(q.model),
    cap = q.ancillas,
    budget = q.maxExactTransitions ?? 1_000_000;
  if (
    !Number.isSafeInteger(cap) ||
    cap < 1 ||
    cap > 512 ||
    !Number.isSafeInteger(q.cnotCycleTicks) ||
    q.cnotCycleTicks < 1 ||
    !Number.isSafeInteger(q.measurementResetTicks) ||
    q.measurementResetTicks < 0 ||
    !Number.isSafeInteger(q.feedForwardTicks) ||
    q.feedForwardTicks < 0 ||
    !Number.isSafeInteger(budget) ||
    budget < 0 ||
    budget > 1_000_000
  )
    throw new RangeError('Invalid parity ancilla scheduling context');
  const active = p.terms
    .filter((t) => t.mask !== 0n)
    .map((t) => ({ ...t, weight: t.support.replace(/0/g, '').length }));
  const maxTicks = active.reduce(
    (sum, t) =>
      sum +
      BigInt(t.weight) * BigInt(q.cnotCycleTicks) +
      BigInt(q.measurementResetTicks) +
      BigInt(q.feedForwardTicks),
    0n,
  );
  if (maxTicks > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Parity ancilla schedule exceeds safe integer time');
  const degree = Array.from(
      { length: p.n },
      (_, i) => active.filter((t) => t.mask & (1n << BigInt(i))).length,
    ),
    collisionLowerBound = Math.max(...degree),
    capacityLowerBound = Math.ceil(active.length / cap);
  const batchLowerBound = Math.max(collisionLowerBound, capacityLowerBound);
  const scheduleDigest = createHash('sha256')
    .update(
      JSON.stringify({
        modelDigest: p.modelDigest,
        ancillas: cap,
        cnotCycleTicks: q.cnotCycleTicks,
        measurementResetTicks: q.measurementResetTicks,
        feedForwardTicks: q.feedForwardTicks,
      }),
    )
    .digest('hex');
  return {
    p,
    active,
    cap,
    budget,
    collisionLowerBound,
    capacityLowerBound,
    batchLowerBound,
    scheduleDigest,
  };
}
function duration(q: ParityAncillaScheduleRequest, w: number) {
  return w * q.cnotCycleTicks + q.measurementResetTicks + q.feedForwardTicks;
}
/** Direct witness check: each nonidentity check appears once; all data
 * supports inside a batch are disjoint; ancilla count and declared clock
 * durations are respected. No target topology or real controller is implied.
 */
export function verifyParityAncillaBatches(
  q: ParityAncillaScheduleRequest,
  batches: readonly ParityAncillaBatch[],
): boolean {
  const { active, cap } = ancillaContext(q),
    byId = new Map(active.map((t) => [t.id, t])),
    seen = new Set<string>();
  const raw: unknown = batches;
  if (!Array.isArray(raw) || batches.length > active.length) return false;
  let tick = 0;
  for (const batch of batches) {
    const ids: unknown = batch.termIds;
    if (
      !Array.isArray(ids) ||
      batch.termIds.length === 0 ||
      batch.termIds.length > cap ||
      batch.startTick !== tick
    )
      return false;
    let used = 0n,
      w = 0;
    for (const id of batch.termIds) {
      const term = byId.get(id);
      if (!term || seen.has(id) || (used & term.mask) !== 0n) return false;
      seen.add(id);
      used |= term.mask;
      w = Math.max(w, term.weight);
    }
    if (batch.cnotRounds !== w || batch.endTick !== tick + duration(q, w)) return false;
    tick = batch.endTick;
  }
  return seen.size === active.length;
}
/** Bounded exact minimum batch count for the disjoint-data, limited-ancilla
 * syndrome-extraction abstraction. Variable support sizes are accounted for
 * in the returned clock witness; minimum batch count is not necessarily
 * minimum elapsed time. The deterministic first-fit candidate is retained
 * if the exact search budget is exhausted.
 */
export function scheduleParityAncillaBatches(
  q: ParityAncillaScheduleRequest,
): ParityAncillaScheduleReport {
  const p = ancillaContext(q),
    n = p.active.length;
  const conflicts = p.active.map((a) =>
    p.active
      .map((b, i) => (a.id !== b.id && (a.mask & b.mask) !== 0n ? i : -1))
      .filter((i) => i >= 0),
  );
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) =>
      conflicts[b]!.length - conflicts[a]!.length ||
      p.active[b]!.weight - p.active[a]!.weight ||
      a - b,
  );
  const greedy: Array<{ ids: number[]; mask: bigint }> = [];
  for (const i of order) {
    const t = p.active[i]!,
      b = greedy.find((b) => b.ids.length < p.cap && (b.mask & t.mask) === 0n);
    if (b) {
      b.ids.push(i);
      b.mask |= t.mask;
    } else greedy.push({ ids: [i], mask: t.mask });
  }
  let best = greedy.map((b) => b.ids),
    proof: ParityAncillaScheduleReport['proof'] =
      best.length === p.batchLowerBound ? 'lower-bound' : 'unproved',
    exactTransitions = 0;
  if (proof === 'unproved' && n <= 18 && p.budget > 0) {
    const full = (1 << n) - 1,
      conf = conflicts.map((list) => list.reduce((m, i) => m | (1 << i), 0));
    const memo = new Map<number, { count: number; subset: number }>([[0, { count: 0, subset: 0 }]]);
    function solve(mask: number): number | null {
      const cached = memo.get(mask);
      if (cached) return cached.count;
      const first = mask & -mask,
        firstIndex = 31 - Math.clz32(first),
        choices = mask & ~first & ~conf[firstIndex]!;
      let count = Infinity,
        choice = 0;
      function visit(remaining: number, subset: number, size: number): boolean {
        if (exactTransitions >= p.budget) return false;
        exactTransitions++;
        const child = solve(mask & ~subset);
        if (child === null) return false;
        if (child + 1 < count) {
          count = child + 1;
          choice = subset;
        }
        if (size >= p.cap) return true;
        for (let left = remaining; left !== 0; left &= left - 1) {
          const bit = left & -left,
            i = 31 - Math.clz32(bit);
          if (!visit(left & ~bit & ~conf[i]!, subset | bit, size + 1)) return false;
        }
        return true;
      }
      if (!visit(choices, first, 1)) return null;
      memo.set(mask, { count, subset: choice });
      return count;
    }
    const optimum = solve(full);
    if (optimum !== null) {
      const exact: number[][] = [];
      for (let mask = full; mask !== 0;) {
        const subset = memo.get(mask)!.subset;
        exact.push(Array.from({ length: n }, (_, i) => i).filter((i) => subset & (1 << i)));
        mask &= ~subset;
      }
      if (exact.length !== optimum) throw new Error('Parity ancilla DP reconstruction mismatch');
      best = exact;
      proof = 'exhaustive';
    }
  }
  let tick = 0;
  const batches = best.map((ids) => {
    const w = Math.max(...ids.map((i) => p.active[i]!.weight)),
      startTick = tick;
    tick += duration(q, w);
    return { termIds: ids.map((i) => p.active[i]!.id), cnotRounds: w, startTick, endTick: tick };
  });
  if (!verifyParityAncillaBatches(q, batches))
    throw new Error('Parity ancilla batch witness mismatch');
  return {
    modelDigest: p.p.modelDigest,
    scheduleDigest: p.scheduleDigest,
    batches,
    greedyBatchCount: greedy.length,
    collisionLowerBound: p.collisionLowerBound,
    capacityLowerBound: p.capacityLowerBound,
    batchLowerBound: p.batchLowerBound,
    batchCountProvedOptimal: proof !== 'unproved',
    proof,
    exactTransitions,
    makespanTicks: tick,
    quantumAdvantageClaimAllowed: false,
  };
}
