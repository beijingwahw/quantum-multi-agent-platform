import {
  isObservedSpinRow,
  validateObservedShotCounts,
} from '../core/qpu/observed-shot-evidence.js';
import type { QpuSampleSet } from '../core/qpu/quantum-backend.js';
import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { EffectiveHamiltonianRational as Rational } from './quasidegenerate-effective-hamiltonian.js';
export interface ObservedIsingRead {
  readonly spins: readonly number[];
  readonly occurrences: number;
}
export interface IsingGroundSamplingRequest {
  readonly fields: readonly number[];
  readonly edges: ReadonlyArray<{
    readonly u: number;
    readonly v: number;
    readonly coupling: number;
  }>;
  readonly reads: readonly ObservedIsingRead[];
  readonly confidenceDelta?: Rational;
  readonly maxWork?: number;
}
export interface FrustratedRingSamplingRequest {
  readonly qubits: number;
  readonly reads: readonly ObservedIsingRead[];
  readonly confidenceDelta?: Rational;
}
interface GroundReference {
  n: number;
  digest: string;
  energyUnits: bigint;
  keys: string[];
  flipSectors: boolean;
  method: 'complete-bounded-census' | 'analytic-frustrated-ring';
}
const keyOf = (spins: readonly number[]) => spins.map((s) => (s === -1 ? '1' : '0')).join('');
const flipKey = (s: string) => Array.from(s, (x) => (x === '1' ? '0' : '1')).join('');
const sectorKey = (s: string) => {
  const b = flipKey(s);
  return s < b ? s : b;
};
const abs = (x: bigint) => (x < 0n ? -x : x);
const SCALE = 1n << 1074n;
function boundedReference(o: Omit<IsingGroundSamplingRequest, 'reads'>): GroundReference {
  const n = o.fields.length,
    work = o.maxWork ?? 20_000_000;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 20 ||
    !Number.isSafeInteger(work) ||
    work < 1 ||
    work > 20_000_000 ||
    o.edges.length > (n * (n - 1)) / 2 ||
    2 ** n * (n + o.edges.length + 1) > work
  )
    throw new RangeError('Exact Ising ground census work bound exceeded');
  const h = o.fields.map(exactBinary64Units),
    seen = new Set<number>();
  const edges = o.edges
    .map((e) => {
      if (
        !Number.isSafeInteger(e.u) ||
        !Number.isSafeInteger(e.v) ||
        e.u < 0 ||
        e.v < 0 ||
        e.u >= n ||
        e.v >= n ||
        e.u === e.v
      )
        throw new RangeError('Invalid Ising ground reference edge');
      const u = Math.min(e.u, e.v),
        v = Math.max(e.u, e.v),
        k = u * n + v;
      if (seen.has(k)) throw new RangeError('Duplicate Ising ground reference edge');
      seen.add(k);
      return { u, v, J: exactBinary64Units(e.coupling) };
    })
    .sort((a, b) => a.u - b.u || a.v - b.v);
  let energyUnits: bigint | null = null,
    keys: string[] = [];
  for (let bits = 0; bits < 2 ** n; bits++) {
    let e = 0n;
    for (let i = 0; i < n; i++) e += bits & (1 << i) ? -h[i]! : h[i]!;
    for (const j of edges) e += !!(bits & (1 << j.u)) === !!(bits & (1 << j.v)) ? j.J : -j.J;
    if (energyUnits === null || e < energyUnits) {
      energyUnits = e;
      keys = [];
    }
    if (e === energyUnits)
      keys.push(Array.from({ length: n }, (_, i) => (bits & (1 << i) ? '1' : '0')).join(''));
  }
  if (energyUnits === null || !keys.length) throw new Error('Empty exact Ising ground manifold');
  return {
    n,
    digest: createHash('sha256')
      .update(
        JSON.stringify({ h: h.map(String), edges: edges.map((e) => [e.u, e.v, e.J.toString()]) }),
      )
      .digest('hex'),
    energyUnits,
    keys,
    flipSectors: h.every((x) => x === 0n),
    method: 'complete-bounded-census',
  };
}
/** Eq. (7), (9)–(14) of arXiv:2610.29035v1. Positive couplers in
 * H=sum J*s_i*s_j, zero field; odd antipodal couplers are 1/2. */
function ringReference(n: number): GroundReference {
  if (!Number.isSafeInteger(n) || n < 5 || n > 1024)
    throw new RangeError('Invalid bounded frustrated ring size');
  const mod = n % 4,
    half = Math.floor(n / 2),
    keys: string[] = [];
  const energyTwice =
    mod === 0 ? -3 * n + 8 : mod === 2 ? -3 * n : mod === 1 ? -2 * n + 5 : -2 * n + 3;
  const defects =
    mod === 2
      ? [[]]
      : mod === 0
        ? Array.from({ length: half }, (_, i) => [i, i + half])
        : Array.from({ length: n }, (_, i) => [i]);
  for (const d of defects) {
    const set = new Set(d);
    for (const spin of [1, -1]) {
      const v = [spin];
      for (let i = 0; i < n - 1; i++) v.push(set.has(i) ? v[i]! : -v[i]!);
      if ((v[n - 1] === v[0]) !== set.has(n - 1))
        throw new Error('Ring defect parity construction failed');
      let e = 0;
      for (let i = 0; i < n; i++) e += 2 * v[i]! * v[(i + 1) % n]!;
      for (let i = 0; i < (n % 2 === 0 ? half : n); i++)
        e += (n % 2 === 0 ? 2 : 1) * v[i]! * v[(i + half) % n]!;
      if (e !== energyTwice) throw new Error('Analytic ring ground energy replay failed');
      keys.push(keyOf(v));
    }
  }
  if (new Set(keys).size !== keys.length || keys.length !== (mod === 2 ? 2 : mod === 0 ? n : 2 * n))
    throw new Error('Analytic ring ground census mismatch');
  return {
    n,
    digest: createHash('sha256')
      .update(
        'frustrated-max-separated-ring-v1:' +
          n +
          ':positive-nn-1:positive-antipodal-even-1-odd-half',
      )
      .digest('hex'),
    energyUnits: BigInt(energyTwice) * (SCALE / 2n),
    keys,
    flipSectors: true,
    method: 'analytic-frustrated-ring',
  };
}
export function certifyFrustratedRingGroundManifold(n: number) {
  const ref = ringReference(n);
  return {
    modelDigest: ref.digest,
    qubits: n,
    groundEnergy: ser(
      ref.energyUnits % SCALE === 0n
        ? { n: ref.energyUnits / SCALE, d: 1n }
        : { n: ref.energyUnits / (SCALE / 2n), d: 2n },
    ),
    groundDegeneracy: ref.keys.length,
    defectSectors: ref.keys.length / 2,
    groundStateKeys: ref.keys,
    representation: '1 means spin -1; 0 means spin +1' as const,
    referenceMethod: ref.method,
    sourceAnalyticFamilyRequired: true as const,
  };
}
function audit(
  ref: GroundReference,
  reads: readonly ObservedIsingRead[],
  confidenceDelta?: Rational,
) {
  if (reads.length < 1 || reads.length > 1_000_000 || reads.length * ref.n > 20_000_000)
    throw new RangeError('Ground sampling read census work bound exceeded');
  const A = boundedComplexRational(4096),
    { f, add, sub } = A,
    z = f(0n),
    one = f(1n);
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    min = (a: R, b: R) => (cmp(a, b) <= 0n ? a : b),
    max = (a: R, b: R) => (cmp(a, b) >= 0n ? a : b);
  const ground = new Map(ref.keys.map((k) => [k, 0n]));
  let total = 0n,
    invalid = 0n,
    hits = 0n;
  for (const row of reads) {
    if (!Number.isSafeInteger(row.occurrences) || row.occurrences < 0)
      throw new RangeError('Invalid observed Ising occurrence count');
    if (row.occurrences === 0) continue;
    const count = BigInt(row.occurrences);
    total += count;
    if (total > BigInt(Number.MAX_SAFE_INTEGER))
      throw new RangeError('Observed Ising read count overflow');
    if (!isObservedSpinRow(row.spins, ref.n)) {
      invalid += count;
      continue;
    }
    const key = keyOf(row.spins),
      old = ground.get(key);
    if (old !== undefined) {
      ground.set(key, old + count);
      hits += count;
    }
  }
  if (total === 0n) throw new RangeError('No observed Ising reads');
  const G = BigInt(ground.size),
    covered = Array.from(ground.values()).filter((c) => c > 0n).length;
  const tv =
    hits === 0n
      ? null
      : f(
          Array.from(ground.values()).reduce((s, c) => s + abs(c * G - hits), 0n),
          2n * hits * G,
        );
  const sectors = new Map<string, bigint[]>();
  if (ref.flipSectors)
    for (const [k, c] of ground) {
      const s = sectorKey(k),
        v = sectors.get(s) ?? [];
      v.push(c);
      sectors.set(s, v);
    }
  if (ref.flipSectors && Array.from(sectors.values()).some((v) => v.length !== 2))
    throw new Error('Ground spin-reversal sector census mismatch');
  const sector = ref.flipSectors
    ? {
        sectors: sectors.size,
        covered: Array.from(sectors.values()).filter((v) => v[0]! + v[1]! > 0n).length,
        conditionalSectorTv:
          hits === 0n
            ? null
            : f(
                Array.from(sectors.values()).reduce(
                  (s, v) => s + abs((v[0]! + v[1]!) * BigInt(sectors.size) - hits),
                  0n,
                ),
                2n * hits * BigInt(sectors.size),
              ),
        withinSectorSpinFlipTv:
          hits === 0n
            ? null
            : f(
                Array.from(sectors.values()).reduce((s, v) => s + abs(v[0]! - v[1]!), 0n),
                2n * hits,
              ),
      }
    : null;
  const confidence =
    confidenceDelta === undefined
      ? null
      : (() => {
          const delta = A.pc({
            realNumerator: confidenceDelta.numerator,
            imaginaryNumerator: 0,
            denominator: confidenceDelta.denominator,
          }).re;
          if (delta.n <= 0n || cmp(delta, one) >= 0n)
            throw new RangeError('Invalid ground sampling confidence delta');
          // Allocate a third of delta to each hit/state/sector confidence assertion.
          // For TV, the supremum over all subsets needs 2^K one-sided Hoeffding
          // events, not an incorrect statement that K independent bins were seen.
          let k = 0n;
          while ((1n << k) * delta.n < 3n * delta.d) k++;
          const sqrtUpper = (num: bigint, den: bigint) => {
            const s = 1n << 64n,
              v = (num * s * s + den - 1n) / den;
            if (v === 0n) return z;
            let root = 1n << BigInt(Math.ceil(v.toString(2).length / 2));
            for (let y = (root + v / root) / 2n; y < root; y = (root + v / root) / 2n) root = y;
            return f(root * root === v ? root : root + 1n, s);
          };
          const around = (v: R, count: bigint, kappa: bigint) => {
            const radius = min(one, sqrtUpper(kappa, 2n * count));
            return {
              lower: ser(max(z, sub(v, radius))),
              upper: ser(min(one, add(v, radius))),
              radius: ser(radius),
            };
          };
          return {
            jointFailureProbabilityUpper: ser(delta),
            iidReadAssumptionRequired: true as const,
            conditionalOnObservedGroundHits: true as const,
            rawGroundHit: around(f(hits, total), total, k + 1n),
            conditionalStateTv: tv === null ? null : around(tv, hits, k + G),
            conditionalSectorTv:
              sector?.conditionalSectorTv == null
                ? null
                : around(sector.conditionalSectorTv, hits, k + BigInt(sector.sectors)),
          };
        })();
  return {
    modelDigest: ref.digest,
    qubits: ref.n,
    groundEnergyUnits: ref.energyUnits.toString(),
    exponent2: -1074 as const,
    referenceMethod: ref.method,
    groundDegeneracy: ground.size,
    observedGroundStates: covered,
    groundStateCoverage: ser(f(BigInt(covered), G)),
    totalReads: Number(total),
    invalidReads: Number(invalid),
    excitedReads: Number(total - invalid - hits),
    groundHits: Number(hits),
    groundHitAllReads: ser(f(hits, total)),
    groundHitConditionalOnValidReads: total === invalid ? null : ser(f(hits, total - invalid)),
    conditionalStateTv: tv === null ? null : ser(tv),
    conditionalGroundEnergyHistogramTv: hits === 0n ? null : ser(z),
    ...(sector === null
      ? {}
      : {
          spinReversalSectors: {
            sectors: sector.sectors,
            covered: sector.covered,
            conditionalSectorTv:
              sector.conditionalSectorTv === null ? null : ser(sector.conditionalSectorTv),
            withinSectorSpinFlipTv:
              sector.withinSectorSpinFlipTv === null ? null : ser(sector.withinSectorSpinFlipTv),
          },
        }),
    ...(confidence === null ? {} : { confidence }),
    optimizationHitDoesNotCertifyFairSampling: true as const,
    populationUniformityCertified: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
export function auditExactIsingGroundSampling(o: IsingGroundSamplingRequest) {
  return audit(boundedReference(o), o.reads, o.confidenceDelta);
}
export function auditFrustratedRingGroundSampling(o: FrustratedRingSamplingRequest) {
  return audit(ringReference(o.qubits), o.reads, o.confidenceDelta);
}

/** Audit an actual logical sample histogram without consulting provider
 * energies or deduplicating occurrence counts. Hardware origin remains a
 * backend declaration, not an independent experimental attestation. */
export function auditObservedQpuGroundSamples(
  o:
    | (Omit<IsingGroundSamplingRequest, 'reads'> & { readonly samples: QpuSampleSet })
    | (Omit<FrustratedRingSamplingRequest, 'reads'> & { readonly samples: QpuSampleSet }),
) {
  const ref = 'fields' in o ? boundedReference(o) : ringReference(o.qubits);
  return auditObserved(ref, o.samples, o.confidenceDelta);
}
function auditObserved(ref: GroundReference, samples: QpuSampleSet, confidenceDelta?: Rational) {
  const total = validateObservedShotCounts(samples, 'ground-manifold audit', ref.n);
  const reads = Array.from({ length: samples.spins.length }, (_, i) => ({
    spins: samples.spins[i] ?? [],
    occurrences: samples.occurrences[i]!,
  }));
  const result = audit(ref, reads, confidenceDelta);
  if (result.totalReads !== total) throw new Error('QPU ground audit raw count mismatch');
  return {
    ...result,
    observedExecutionEvidence: {
      declaredRealHardware: samples.realHardware,
      executionOrigin: samples.executionOrigin ?? 'unattributed',
      totalReads: total,
      providerReportedEnergiesUsed: false as const,
    },
  };
}

/** Two-run comparison on one complete frozen manifold. Joint confidence
 * spends delta/2 within each audit. Raw hit and conditional fairness are
 * separate directions; neither establishes matched wall time or advantage. */
export function compareObservedQpuGroundSampling(
  o: (
    | Omit<IsingGroundSamplingRequest, 'reads' | 'confidenceDelta'>
    | Omit<FrustratedRingSamplingRequest, 'reads' | 'confidenceDelta'>
  ) & {
    readonly first: { readonly id: string; readonly samples: QpuSampleSet };
    readonly second: { readonly id: string; readonly samples: QpuSampleSet };
    readonly confidenceDelta: Rational;
  },
) {
  if (!o.first.id.trim() || !o.second.id.trim() || o.first.id === o.second.id)
    throw new RangeError('Distinct sampling run identities required');
  const A = boundedComplexRational(4096),
    { scale, sub } = A;
  const parse = (x: Rational) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const delta = parse(o.confidenceDelta);
  if (delta.n <= 0n || delta.n >= delta.d)
    throw new RangeError('Invalid comparison confidence delta');
  const half = ser(scale(delta, 1n, 2n)),
    ref = 'fields' in o ? boundedReference(o) : ringReference(o.qubits);
  const a = auditObserved(ref, o.first.samples, half),
    b = auditObserved(ref, o.second.samples, half);
  if (a.confidence === undefined || b.confidence === undefined)
    throw new Error('Missing ground run confidence');
  const difference = (
    first: Rational,
    second: Rational,
    loA: Rational,
    hiA: Rational,
    loB: Rational,
    hiB: Rational,
  ) => {
    const point = sub(parse(second), parse(first)),
      lo = sub(parse(loB), parse(hiA)),
      hi = sub(parse(hiB), parse(loA));
    return {
      point: ser(point),
      lower: ser(lo),
      upper: ser(hi),
      certifiedIncrease: lo.n > 0n,
      certifiedDecrease: hi.n < 0n,
    };
  };
  const ah = a.confidence.rawGroundHit,
    bh = b.confidence.rawGroundHit,
    hit = difference(
      a.groundHitAllReads,
      b.groundHitAllReads,
      ah.lower,
      ah.upper,
      bh.lower,
      bh.upper,
    );
  const av = a.confidence.conditionalStateTv,
    bv = b.confidence.conditionalStateTv,
    tv =
      a.conditionalStateTv === null || b.conditionalStateTv === null || av === null || bv === null
        ? null
        : difference(
            a.conditionalStateTv,
            b.conditionalStateTv,
            av.lower,
            av.upper,
            bv.lower,
            bv.upper,
          );
  return {
    modelDigest: ref.digest,
    firstRunId: o.first.id,
    secondRunId: o.second.id,
    first: a,
    second: b,
    sameRawReadBudget: a.totalReads === b.totalReads,
    groundHitDifference: hit,
    conditionalStateTvDifference: tv,
    certifiedOptimizationImproved: hit.certifiedIncrease,
    certifiedConditionalFairnessWorsened: tv?.certifiedIncrease ?? false,
    certifiedConditionalFairnessImproved: tv?.certifiedDecrease ?? false,
    jointFailureProbabilityUpper: ser(delta),
    iidReadAssumptionsRequired: true as const,
    runtimeAndResourceBudgetsMatched: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
