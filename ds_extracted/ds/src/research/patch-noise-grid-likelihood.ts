import { createHash } from 'node:crypto';
import {
  evaluatePatchNoiseIdentifiability,
  type PatchNoiseIdentifiabilityRequest,
} from './patch-noise-identifiability.js';
import type { PatchNoiseObservation } from './patch-noise-parameter-bounds.js';
/** Exact finite-grid reference for the fixed patch composite likelihood of
 * arXiv:2602.19722v4. Not differentiable fitting or a full joint likelihood
 * for overlapping patch observations. */
interface GridFraction {
  readonly numerator: number;
  readonly denominator: number;
}
interface PatchPopulation {
  readonly seriesId: string;
  readonly observations: readonly PatchNoiseObservation[];
}
export interface PatchNoiseGridLikelihoodRequest {
  readonly contextId: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly model: PatchNoiseIdentifiabilityRequest;
  readonly parameterGrids: ReadonlyArray<{
    readonly parameterId: string;
    readonly values: readonly GridFraction[];
  }>;
  readonly training: PatchPopulation;
  readonly heldOut?: PatchPopulation;
  readonly baseline?: ReadonlyArray<{ readonly parameterId: string; readonly value: GridFraction }>;
  readonly maxGridPoints: number;
  readonly maxTiedWitnesses?: number;
  readonly maxLikelihoodWork: number;
  readonly maxLikelihoodIntegerBits: number;
}
type F = { n: bigint; d: bigint };
const O: F = { n: 1n, d: 1n },
  Z: F = { n: 0n, d: 1n };
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const out = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
export function fitPatchNoiseGridLikelihood(input: PatchNoiseGridLikelihoodRequest) {
  const r = structuredClone(input),
    m = r.model,
    bits = r.maxLikelihoodIntegerBits,
    tieCap = r.maxTiedWitnesses ?? 64;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    !nonneg(tieCap) ||
    tieCap > 1024 ||
    !pos(r.maxGridPoints) ||
    r.maxGridPoints > 100000 ||
    !pos(r.maxLikelihoodWork) ||
    r.maxLikelihoodWork > 20000000 ||
    !pos(bits) ||
    bits > 65536 ||
    !isArray(m.patches) ||
    m.patches.length < 1 ||
    m.patches.length > 128 ||
    m.patches.some((p) => p.detectorIds.length < 1 || p.detectorIds.length > 12) ||
    !isArray(m.mechanisms) ||
    m.mechanisms.length > 4096 ||
    !isArray(r.parameterGrids) ||
    r.parameterGrids.length < 1 ||
    r.parameterGrids.length > 12
  )
    throw new RangeError('Invalid bounded patch likelihood request');
  const structural = evaluatePatchNoiseIdentifiability(m),
    parameterIds = structural.parameterOrder,
    grid = new Map<string, F[]>();
  let work = 0;
  const charge = () => {
    if (work === r.maxLikelihoodWork) throw new RangeError('Patch likelihood work exhausted');
    work++;
  };
  const check = (x: bigint) => {
    if (x < 0n || x.toString(2).length > bits)
      throw new RangeError('Patch likelihood integer budget exhausted');
    return x;
  };
  const f = (a: bigint, b = 1n): F => {
    charge();
    if (a < 0n || b <= 0n) throw new RangeError('Invalid likelihood fraction');
    const g = gcd(a, b);
    return { n: check(a / g), d: check(b / g) };
  };
  const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
  const pow = (a: F, n: number) => {
    let x = a,
      y = O,
      k = n;
    while (k > 0) {
      if (k % 2 === 1) y = mul(y, x);
      k = Math.floor(k / 2);
      if (k > 0) x = mul(x, x);
    }
    return y;
  };
  const prob = (a: GridFraction) => {
    if (
      !nonneg(a.numerator) ||
      !pos(a.denominator) ||
      2n * BigInt(a.numerator) >= BigInt(a.denominator)
    )
      throw new RangeError('Invalid sub-half mechanism grid probability');
    return f(BigInt(a.numerator), BigInt(a.denominator));
  };
  let gridPoints = 1;
  for (const g of r.parameterGrids) {
    if (
      !parameterIds.includes(g.parameterId) ||
      grid.has(g.parameterId) ||
      !isArray(g.values) ||
      g.values.length < 1 ||
      g.values.length > 32
    )
      throw new RangeError('Invalid tied parameter grid');
    const values = g.values
      .map(prob)
      .sort((a, b) => (cmp(a, b) < 0n ? -1 : cmp(a, b) > 0n ? 1 : 0));
    if (values.some((a, i) => i > 0 && cmp(a, values[i - 1]!) === 0n))
      throw new RangeError('Duplicate parameter grid value');
    grid.set(g.parameterId, values);
    gridPoints *= values.length;
    if (gridPoints > r.maxGridPoints)
      throw new RangeError('Patch likelihood grid budget exhausted');
  }
  if (grid.size !== parameterIds.length) throw new RangeError('Missing tied parameter grid');
  const patches = m.patches.map((p) => {
    const index = new Map(p.detectorIds.map((d, i) => [d, i]));
    return {
      id: p.id,
      n: p.detectorIds.length,
      mechanisms: m.mechanisms.flatMap((e) => {
        let mask = 0;
        for (const d of e.detectorIds) {
          const j = index.get(d);
          if (j !== undefined) mask |= 1 << j;
        }
        return mask === 0 ? [] : [{ mask, parameter: e.parameterId }];
      }),
    };
  });
  function population(q: PatchPopulation) {
    if (
      typeof q.seriesId !== 'string' ||
      !q.seriesId.trim() ||
      !isArray(q.observations) ||
      q.observations.length !== patches.length
    )
      throw new RangeError('Invalid fixed patch population');
    const observed = new Map<string, Map<number, number>>();
    for (const p of q.observations) {
      const meta = patches.find((x) => x.id === p.patchId);
      if (
        meta === undefined ||
        observed.has(p.patchId) ||
        !isArray(p.counts) ||
        p.counts.length < 1 ||
        p.counts.length > 2 ** meta.n
      )
        throw new RangeError('Invalid patch histogram identity or size');
      let total = 0;
      const counts = new Map<number, number>();
      for (const row of p.counts) {
        if (
          typeof row.word !== 'string' ||
          row.word.length !== meta.n ||
          !/^[01]+$/.test(row.word) ||
          !nonneg(row.count) ||
          !Number.isSafeInteger(total + row.count) ||
          total + row.count > 1000000
        )
          throw new RangeError('Invalid patch histogram row');
        let mask = 0;
        for (let j = 0; j < meta.n; j++) if (row.word[j] === '1') mask |= 1 << j;
        if (counts.has(mask)) throw new RangeError('Duplicate patch syndrome word');
        counts.set(mask, row.count);
        total += row.count;
      }
      if (total === 0) throw new RangeError('Empty patch population');
      observed.set(p.patchId, counts);
    }
    return observed;
  }
  const train = population(r.training),
    held = r.heldOut === undefined ? null : population(r.heldOut);
  if (r.heldOut?.seriesId === r.training.seriesId)
    throw new RangeError('Training and held-out patch population identities overlap');
  function likelihood(values: Map<string, F>, observed: Map<string, Map<number, number>>) {
    let result = O;
    for (const p of patches) {
      const size = 2 ** p.n;
      let mass = Array<bigint>(size).fill(0n);
      mass[0] = 1n;
      let den = 1n;
      for (const e of p.mechanisms) {
        const v = values.get(e.parameter)!;
        if (v.n === 0n) continue;
        const next = Array<bigint>(size);
        for (let j = 0; j < size; j++) {
          charge();
          next[j] = check(mass[j]! * (v.d - v.n) + mass[j ^ e.mask]! * v.n);
        }
        mass = next;
        den = check(den * v.d);
      }
      if (mass.reduce((a, b) => a + b, 0n) !== den)
        throw new Error('Patch XOR distribution normalization mismatch');
      for (const [mask, count] of observed.get(p.id)!) {
        if (count === 0) continue;
        if (mass[mask] === 0n) return Z;
        result = mul(result, pow(f(mass[mask]!, den), count));
      }
    }
    return result;
  }
  const values = new Map<string, F>();
  const tieWitnesses: Array<Map<string, F>> = [];
  let best: F | null = null,
    selected: Map<string, F> | null = null,
    ties = 0,
    visited = 0;
  function visit(i: number) {
    charge();
    if (i === parameterIds.length) {
      visited++;
      const v = likelihood(values, train),
        currentBest = best;
      if (currentBest === null || cmp(v, currentBest) > 0n) {
        best = v;
        selected = new Map(values);
        ties = 1;
        tieWitnesses.length = 0;
        if (tieCap > 0) tieWitnesses.push(new Map(values));
      } else if (cmp(v, currentBest) === 0n) {
        ties++;
        if (tieWitnesses.length < tieCap) tieWitnesses.push(new Map(values));
      }
      return;
    }
    const id = parameterIds[i]!;
    for (const v of grid.get(id)!) {
      values.set(id, v);
      visit(i + 1);
    }
  }
  visit(0);
  if (visited !== gridPoints) throw new Error('Incomplete likelihood candidate population');
  const admitted = (): { best: F | null; selected: Map<string, F> | null } => ({ best, selected }),
    a = admitted();
  const fitted = a.best !== null && a.best.n !== 0n ? a.selected : null;
  let baseline: Map<string, F> | null = null;
  if (r.baseline !== undefined) {
    baseline = new Map();
    for (const v of r.baseline) {
      if (!parameterIds.includes(v.parameterId) || baseline.has(v.parameterId))
        throw new RangeError('Invalid baseline parameter');
      baseline.set(v.parameterId, prob(v.value));
    }
    if (baseline.size !== parameterIds.length) throw new RangeError('Missing baseline parameter');
  }
  const heldScore = held === null || fitted === null ? null : likelihood(fitted, held),
    baseHeld = held === null || baseline === null ? null : likelihood(baseline, held);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    structuralIdentifiability: structural,
    status:
      fitted === null
        ? ('all-grid-models-impossible' as const)
        : ('maximum-on-declared-grid' as const),
    gridPoints,
    visited,
    tiedMaximumCandidates: ties,
    tiedWitnessesComplete: fitted !== null && tieWitnesses.length === ties,
    tiedWitnesses:
      fitted === null
        ? []
        : tieWitnesses.map((w) =>
            [...w].map(([parameterId, v]) => ({ parameterId, probability: out(v) })),
          ),
    selected:
      fitted === null
        ? null
        : [...fitted].map(([parameterId, v]) => ({ parameterId, probability: out(v) })),
    trainingCompositeLikelihood: a.best === null ? null : out(a.best),
    heldOutCompositeLikelihood: heldScore === null ? null : out(heldScore),
    baselineHeldOutCompositeLikelihood: baseHeld === null ? null : out(baseHeld),
    heldOutComparison:
      heldScore === null || baseHeld === null
        ? null
        : cmp(heldScore, baseHeld) > 0n
          ? ('higher' as const)
          : cmp(heldScore, baseHeld) < 0n
            ? ('lower' as const)
            : ('equal' as const),
    work,
    scope: 'finite-fixed-patch-composite-likelihood-grid' as const,
    continuousMaximumProved: false as const,
    logicalDecodingImprovementProved: false as const,
  };
}
