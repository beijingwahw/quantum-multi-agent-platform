import { createHash } from 'node:crypto';
import type {
  certifyCssFiniteDecoderContraction,
  CssFiniteDecoderContractionRequest,
} from './css-finite-decoder-contraction.js';
export type CssFiniteDecoderContractionReport = ReturnType<
  typeof certifyCssFiniteDecoderContraction
>;
const bits = (x: number, n: number) =>
  Array.from({ length: n }, (_, i) => ((x & (1 << i)) !== 0 ? '1' : '0')).join('');
const value = (s: string) => Array.from(s).reduce((a, b, i) => a | (b === '1' ? 1 << i : 0), 0);
const count = (x: number) => {
  let w = 0;
  while (x) {
    x &= x - 1;
    w++;
  }
  return w;
};
/** Independent explicit stabilizer-group orbit partition, rather than the
 * producer's Gaussian-reduced canonical representation. Recompute all
 * bounded pairs and validate the transmitted concrete violation witnesses. */
export function verifyCssFiniteDecoderContraction(
  input: CssFiniteDecoderContractionRequest,
  claimed: CssFiniteDecoderContractionReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-explicit-stabilizer-orbit-decoder-contraction-replay' as const;
  const safe = (v: number, a: number, b: number) => Number.isSafeInteger(v) && v >= a && v <= b,
    n = r.qubits,
    m = r.checkRows.length;
  const valid = (s: string, len: number) =>
    typeof s === 'string' && s.length === len && /^[01]+$/.test(s);
  if (
    !safe(maxReplayWork, 1, 2_000_000) ||
    !safe(n, 1, 18) ||
    !safe(m, 1, 18) ||
    r.stabilizerRows.length > 18 ||
    !safe(r.errorScale, 0, n) ||
    !safe(r.syndromeFaultScale, 0, m) ||
    !safe(r.maxCensusStates, 1, 262144) ||
    !safe(r.maxPairWork, 1, 2_000_000) ||
    !safe(r.theta.numerator, 0, 1_000_000) ||
    !safe(r.theta.denominator, 1, 1_000_000) ||
    r.theta.numerator >= r.theta.denominator ||
    !safe(r.gamma.numerator, 0, 1_000_000) ||
    !safe(r.gamma.denominator, 1, 1_000_000) ||
    [...r.checkRows, ...r.stabilizerRows].some((s) => !valid(s, n) || !s.includes('1'))
  )
    throw new RangeError('Invalid independent finite decoder contraction request');
  if (p.certificate === null)
    return { status: 'claimed-proof-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        n,
        r.checkRows,
        r.stabilizerRows,
        r.decoder,
        r.errorScale,
        r.syndromeFaultScale,
        r.theta,
        r.gamma,
      ]),
    )
    .digest('hex');
  if (c.modelDigest !== digest)
    return mismatch('original code decoder or contraction policy identity');
  const H = r.checkRows.map(value),
    S = r.stabilizerRows.map(value);
  if (H.some((h) => S.some((s) => count(h & s) % 2 !== 0)))
    throw new RangeError('Noncommuting original CSS sector rows');
  const decoder = new Map<number, number>();
  for (const row of r.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(value(row.syndrome)))
      throw new RangeError('Invalid original decoder table');
    decoder.set(value(row.syndrome), value(row.correction));
  }
  const syndrome = (e: number) => {
    const physical = bits(e, n);
    let s = 0;
    for (const [j, row] of r.checkRows.entries()) {
      let parity = 0;
      for (let i = 0; i < n; i++) if (physical[i] === '1' && row[i] === '1') parity ^= 1;
      s |= parity << j;
    }
    return s;
  };
  let work = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === maxReplayWork) throw new Exhausted();
    work++;
  };
  try {
    let group = new Set<number>([0]);
    for (const row of S) {
      const next = new Set(group);
      for (const v of group) {
        charge();
        next.add(v ^ row);
      }
      group = next;
    }
    const dim = 2 ** n;
    if (dim > r.maxCensusStates)
      return { status: 'quotient-census-budget-exhausted' as const, scope, certificate: null };
    const classes = new Int32Array(dim).fill(-1),
      representatives: Array<{ mask: number; weight: number }> = [];
    for (let e = 0; e < dim; e++) {
      if (classes[e] !== -1) continue;
      const id = representatives.length;
      let min = count(e),
        rep = e;
      for (const s of group) {
        charge();
        const a = e ^ s;
        if (classes[a] !== -1) throw new Error('Overlapping stabilizer group orbits');
        classes[a] = id;
        const w = count(a);
        if (w < min) {
          min = w;
          rep = a;
        }
      }
      representatives.push({ mask: rep, weight: min });
    }
    const reduced = (e: number) => representatives[classes[e]!]!.weight,
      eligible = representatives.filter((e) => e.weight <= r.errorScale),
      faults = Array.from({ length: 2 ** m }, (_, i) => i).filter(
        (x) => count(x) <= r.syndromeFaultScale,
      );
    if (eligible.length * faults.length > r.maxPairWork)
      return { status: 'contraction-pair-budget-exhausted' as const, scope, certificate: null };
    const td = BigInt(r.theta.denominator),
      tn = BigInt(r.theta.numerator),
      gd = BigInt(r.gamma.denominator),
      gn = BigInt(r.gamma.numerator);
    let minimumN = 0n,
      minimumD = 1n,
      zero = true,
      violations = 0;
    for (const e of eligible)
      for (const u of faults) {
        charge();
        const correction = decoder.get(syndrome(e.mask) ^ u);
        if (correction === undefined)
          return mismatch('claimed complete proof has missing decoder row');
        const w = count(u),
          excess = BigInt(reduced(e.mask ^ correction)) * td - tn * BigInt(e.weight);
        if (w === 0 && excess > 0n) zero = false;
        if (w > 0 && excess > 0n && excess * minimumD > minimumN * td * BigInt(w)) {
          minimumN = excess;
          minimumD = td * BigInt(w);
        }
        if (excess * gd > gn * td * BigInt(w)) violations++;
      }
    const gcd = (a: bigint, b: bigint) => {
        while (b !== 0n) {
          const t = a % b;
          a = b;
          b = t;
        }
        return a;
      },
      d = gcd(minimumN, minimumD);
    if (
      c.quotientClasses !== representatives.length ||
      c.eligibleErrorCosets !== eligible.length ||
      c.syndromeFaults !== faults.length ||
      c.pairs !== eligible.length * faults.length ||
      c.zeroFaultContraction !== zero ||
      c.finiteGammaPossible !== zero ||
      c.violations !== violations ||
      c.minGammaNumerator !== (minimumN / d).toString() ||
      c.minGammaDenominator !== (minimumD / d).toString() ||
      (p.status === 'certified-finite-contraction') !== (violations === 0)
    )
      return mismatch('incorrect quotient population or contraction summary');
    const replayWitness = (w: NonNullable<typeof c.firstViolation>) => {
      if (!valid(w.error, n) || !valid(w.syndromeFault, m) || !valid(w.correction, n)) return null;
      const e = value(w.error),
        u = value(w.syndromeFault),
        correction = value(w.correction),
        ew = reduced(e),
        fw = count(u),
        rw = reduced(e ^ correction);
      if (
        count(e) !== ew ||
        decoder.get(syndrome(e) ^ u) !== correction ||
        ew > r.errorScale ||
        fw > r.syndromeFaultScale ||
        w.errorReducedWeight !== ew ||
        w.faultWeight !== fw ||
        w.residualReducedWeight !== rw
      )
        return null;
      return { excess: BigInt(rw) * td - tn * BigInt(ew), fw };
    };
    if (violations === 0) {
      if (c.firstViolation !== null) return mismatch('invented violation witness');
    } else {
      if (c.firstViolation === null) return mismatch('missing violation witness');
      const w = replayWitness(c.firstViolation);
      if (!w || w.excess * gd <= gn * td * BigInt(w.fw))
        return mismatch('invalid concrete contraction violation');
    }
    if (minimumN === 0n) {
      if (c.minimumGammaWitness !== null) return mismatch('invented positive gamma witness');
    } else {
      if (c.minimumGammaWitness === null) return mismatch('missing positive gamma witness');
      const w = replayWitness(c.minimumGammaWitness);
      if (!w || w.fw === 0 || w.excess * minimumD !== minimumN * td * BigInt(w.fw))
        return mismatch('incorrect concrete minimum gamma witness');
    }
    return {
      status:
        violations === 0 ? ('verified-contraction' as const) : ('verified-violation' as const),
      scope,
      certificate: {
        modelDigest: digest,
        quotientClasses: representatives.length,
        pairs: c.pairs,
        violations,
        zeroFaultContraction: zero,
        replayWork: work,
        familyThresholdClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'contraction-replay-work-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
