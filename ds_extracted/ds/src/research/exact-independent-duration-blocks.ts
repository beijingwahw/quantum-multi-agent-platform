import {
  certifyExactTwoSubsetDurationCoupling,
  type DurationMass,
} from './exact-two-subset-duration-coupling.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
export interface IndependentDurationBlocksRequest {
  readonly blocks: ReadonlyArray<{
    readonly id: string;
    readonly marginals: ReadonlyArray<readonly DurationMass[]>;
  }>;
  readonly assumption: 'independent-blocks-arbitrary-dependence-within-two-member-blocks';
  readonly deadline: number;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Convolve conservative stochastic-duration lower CDFs of declared
 * independent blocks. A two-member block admits arbitrary dependence;
 * pointwise sharp CDFs need not be simultaneously sharp at every cutoff. */
export function certifyIndependentDurationBlocks(input: IndependentDurationBlocksRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const assumption: unknown = r.assumption;
  if (
    assumption !== 'independent-blocks-arbitrary-dependence-within-two-member-blocks' ||
    !safe(r.blocks.length, 1, 16) ||
    !safe(r.deadline, 0, 128) ||
    !safe(r.maxRationalBits, 1, 16384) ||
    !safe(r.maxWork, 1, 2000000)
  )
    throw new RangeError('Invalid bounded independent duration block declaration');
  const ids = new Set<string>();
  for (const b of r.blocks) {
    if (
      typeof b.id !== 'string' ||
      !b.id.trim() ||
      b.id.length > 256 ||
      ids.has(b.id) ||
      !safe(b.marginals.length, 1, 2) ||
      b.marginals.some((m) => !safe(m.length, 1, 130))
    )
      throw new RangeError('Invalid or duplicate duration block');
    ids.add(b.id);
  }
  const bits = r.maxRationalBits,
    zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  const parse = (x: { numerator: string; denominator: string }) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
  let work = 0;
  class Exhausted extends Error {
    readonly reason: 'work-budget-exhausted' | 'rational-budget-exhausted';
    constructor(reason: 'work-budget-exhausted' | 'rational-budget-exhausted') {
      super(reason);
      this.reason = reason;
    }
  }
  const charge = () => {
    if (work === r.maxWork) throw new Exhausted('work-budget-exhausted');
    work++;
  };
  const add = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return addExactProbability(a, b, bits);
  };
  const sub = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return exactProbability(a.p * b.q - b.p * a.q, a.q * b.q, bits);
  };
  const mul = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return exactProbability(a.p * b.p, a.q * b.q, bits);
  };
  const scope =
    'declared-independent-duration-blocks-conservative-stochastic-cdf-convolution-not-global-sharpness' as const;
  try {
    let frontier = new Map<number, ExactProbability>([[0, one]]);
    const blockEvidence = [];
    for (const block of r.blocks) {
      let single: Array<{ slots: number | null; probability: ExactProbability }> | null = null;
      if (block.marginals.length === 1) {
        const seen = new Set<number | null>();
        let total = zero;
        single = block.marginals[0]!.map((x) => {
          if ((x.slots !== null && !safe(x.slots, 0, 128)) || seen.has(x.slots))
            throw new RangeError('Invalid singleton duration marginal');
          seen.add(x.slots);
          const p = parse(x.probability);
          total = add(total, p);
          return { slots: x.slots, probability: p };
        });
        if (cmp(total, one) !== 0n)
          throw new RangeError('Singleton duration marginal must sum to one');
      }
      let previous = zero;
      const pmf: Array<{ slots: number; mass: ExactProbability }> = [];
      for (let t = 0; t <= r.deadline; t++) {
        charge();
        let cdf: ExactProbability;
        if (single !== null)
          cdf = single.reduce(
            (sum, x) => (x.slots !== null && x.slots <= t ? add(sum, x.probability) : sum),
            zero,
          );
        else {
          if (work === r.maxWork) throw new Exhausted('work-budget-exhausted');
          const c = certifyExactTwoSubsetDurationCoupling({
            first: block.marginals[0]!,
            second: block.marginals[1]!,
            deadline: t,
            maxRationalBits: bits,
            maxWork: Math.min(1000000, r.maxWork - work),
          });
          if (c.certificate === null) throw new Exhausted(c.status);
          work += c.certificate.work;
          cdf = parse(c.certificate.minimumCompleteByDeadline);
        }
        if (cmp(cdf, previous) < 0n)
          throw new Error('Conservative duration block CDF is not monotone');
        const mass = sub(cdf, previous);
        if (mass.p > 0n) pmf.push({ slots: t, mass });
        previous = cdf;
      }
      blockEvidence.push({
        id: block.id,
        memberCount: block.marginals.length,
        cdfLowerAtDeadline: serializeExactProbability(previous),
        conservativeDurationMass: pmf.map((x) => ({
          slots: x.slots,
          probability: serializeExactProbability(x.mass),
        })),
      });
      const next = new Map<number, ExactProbability>();
      for (const [elapsed, p] of frontier)
        for (const x of pmf) {
          charge();
          const total = elapsed + x.slots;
          if (total <= r.deadline) next.set(total, add(next.get(total) ?? zero, mul(p, x.mass)));
        }
      frontier = next;
    }
    let lower = zero;
    for (const mass of frontier.values()) lower = add(lower, mass);
    return {
      status: 'certified-conservative-lower-bound' as const,
      scope,
      certificate: {
        deadline: r.deadline,
        completeAllByDeadlineLower: serializeExactProbability(lower),
        blockEvidence,
        work,
        globalSharpnessClaimAllowed: false as const,
        empiricalHardwareClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted) return { status: e.reason, scope, certificate: null };
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
