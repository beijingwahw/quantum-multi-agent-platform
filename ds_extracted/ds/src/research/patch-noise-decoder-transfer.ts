import { createHash } from 'node:crypto';
import {
  fitPatchNoiseGridLikelihood,
  type PatchNoiseGridLikelihoodRequest,
} from './patch-noise-grid-likelihood.js';
/** Exact finite synthetic decoder transfer: equal syndrome score need not
 * imply equal logical MAP decisions. Truth is explicitly declared, not fitted. */
export interface PatchNoiseDecoderTransferRequest {
  readonly fit: PatchNoiseGridLikelihoodRequest;
  readonly logicalIds: readonly string[];
  readonly mechanismLogicalEffects: ReadonlyArray<{
    readonly mechanismId: string;
    readonly logicalIds: readonly string[];
  }>;
  readonly truth: ReadonlyArray<{
    readonly parameterId: string;
    readonly numerator: number;
    readonly denominator: number;
  }>;
  readonly maxStates: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const frac = (a: bigint, b: bigint) => {
  const g = gcd(a, b);
  return { numerator: (a / g).toString(), denominator: (b / g).toString() };
};
export function evaluatePatchNoiseDecoderTransfer(input: PatchNoiseDecoderTransferRequest) {
  const r = structuredClone(input),
    m = r.fit.model,
    fit = fitPatchNoiseGridLikelihood(r.fit),
    n = m.detectorIds.length,
    l = r.logicalIds.length;
  if (
    fit.status !== 'maximum-on-declared-grid' ||
    fit.selected === null ||
    !isArray(r.logicalIds) ||
    l < 1 ||
    n + l > 16 ||
    new Set(r.logicalIds).size !== l ||
    r.logicalIds.some((x) => typeof x !== 'string' || !x.trim()) ||
    !pos(r.maxStates) ||
    r.maxStates > 65536 ||
    2 ** (n + l) > r.maxStates ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    !pos(r.maxIntegerBits) ||
    r.maxIntegerBits > 65536 ||
    !isArray(r.mechanismLogicalEffects) ||
    r.mechanismLogicalEffects.length !== m.mechanisms.length ||
    !isArray(r.truth) ||
    r.truth.length !== fit.selected.length
  )
    throw new RangeError('Invalid bounded decoder transfer context');
  const detectors = new Map(m.detectorIds.map((x, i) => [x, i])),
    logicals = new Map(r.logicalIds.map((x, i) => [x, n + i]));
  const effects = new Map<string, number>(),
    mechanismIds = new Set(m.mechanisms.map((x) => x.id));
  for (const e of r.mechanismLogicalEffects) {
    if (
      !mechanismIds.has(e.mechanismId) ||
      effects.has(e.mechanismId) ||
      !isArray(e.logicalIds) ||
      new Set(e.logicalIds).size !== e.logicalIds.length
    )
      throw new RangeError('Invalid logical effect identity');
    let mask = 0;
    for (const j of e.logicalIds) {
      const k = logicals.get(j);
      if (k === undefined) throw new RangeError('Unknown logical effect');
      mask |= 1 << k;
    }
    effects.set(e.mechanismId, mask);
  }
  const mechanisms = m.mechanisms.map((e) => ({
    parameterId: e.parameterId,
    mask: e.detectorIds.reduce((v, d) => v | (1 << detectors.get(d)!), effects.get(e.id)!),
  }));
  type P = { n: bigint; d: bigint };
  const probs = (
    values: ReadonlyArray<{
      parameterId: string;
      numerator: number | string;
      denominator: number | string;
    }>,
  ) => {
    const p = new Map<string, P>();
    for (const v of values) {
      if (!fit.selected!.some((s) => s.parameterId === v.parameterId) || p.has(v.parameterId))
        throw new RangeError('Invalid transfer parameter identity');
      const a = BigInt(v.numerator),
        b = BigInt(v.denominator);
      if (
        (typeof v.numerator === 'number' && !nonneg(v.numerator)) ||
        (typeof v.denominator === 'number' && !pos(v.denominator)) ||
        a < 0n ||
        b <= 0n ||
        2n * a >= b
      )
        throw new RangeError('Invalid transfer probability');
      p.set(v.parameterId, { n: a, d: b });
    }
    if (p.size !== fit.selected!.length) throw new RangeError('Missing transfer parameter');
    return p;
  };
  const chosen = probs(fit.selected.map((s) => ({ parameterId: s.parameterId, ...s.probability }))),
    truth = probs(r.truth);
  const baseline =
    r.fit.baseline === undefined
      ? null
      : probs(r.fit.baseline.map((x) => ({ parameterId: x.parameterId, ...x.value })));
  let work = 0;
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Decoder transfer work exhausted');
    work++;
  };
  const check = (v: bigint) => {
    if (v.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Decoder transfer integer budget exceeded');
    return v;
  };
  const N = 2 ** (n + l),
    D = 2 ** n,
    L = 2 ** l;
  function joint(values: Map<string, P>) {
    let den = 1n,
      weights = Array<bigint>(N).fill(0n);
    weights[0] = 1n;
    for (const e of mechanisms) {
      const v = values.get(e.parameterId)!;
      if (v.n === 0n || e.mask === 0) continue;
      const next = Array<bigint>(N);
      for (let j = 0; j < N; j++) {
        charge();
        next[j] = check(weights[j]! * (v.d - v.n) + weights[j ^ e.mask]! * v.n);
      }
      weights = next;
      den = check(den * v.d);
    }
    if (weights.reduce((a, b) => a + b, 0n) !== den)
      throw new Error('Decoder transfer distribution normalization mismatch');
    return { weights, den };
  }
  const actual = joint(truth);
  function risk(pred: ReturnType<typeof joint>) {
    let correct = 0n,
      abstain = 0n,
      error = 0n;
    const decisions = [];
    for (let s = 0; s < D; s++) {
      let best = -1,
        weight = 0n,
        mass = 0n;
      for (let x = 0; x < L; x++) {
        charge();
        const idx = s + x * D;
        mass += actual.weights[idx]!;
        if (pred.weights[idx]! > weight) {
          weight = pred.weights[idx]!;
          best = x;
        }
      }
      if (mass === 0n) continue;
      if (best < 0) {
        abstain += mass;
        decisions.push({ syndrome: s, logical: null, truthMass: frac(mass, actual.den) });
      } else {
        const ok = actual.weights[s + best * D]!;
        correct += ok;
        error += mass - ok;
        decisions.push({ syndrome: s, logical: best, truthMass: frac(mass, actual.den) });
      }
    }
    if (correct + error + abstain !== actual.den)
      throw new Error('Decoder transfer risk conservation failed');
    return {
      decisions,
      correct: frac(correct, actual.den),
      abstention: frac(abstain, actual.den),
      riskInterval: { lower: frac(error, actual.den), upper: frac(error + abstain, actual.den) },
    };
  }
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ fitDigest: fit.contextDigest, request: r }))
      .digest('hex'),
    fit,
    detectorOrder: [...m.detectorIds],
    logicalOrder: [...r.logicalIds],
    fittedDecoder: risk(joint(chosen)),
    baselineDecoder: baseline === null ? null : risk(joint(baseline)),
    truthMapDecoder: risk(actual),
    work,
    scope: 'exact-declared-independent-dem-logical-transfer' as const,
    empiricalLogicalImprovementProved: false as const,
  };
}
