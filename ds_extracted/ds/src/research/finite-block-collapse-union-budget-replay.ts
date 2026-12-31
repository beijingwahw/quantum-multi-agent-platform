import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { verifyFiniteDependenceRobustCollapseBound } from './finite-dependence-robust-collapse-replay.js';
import type {
  certifyFiniteBlockCollapseUnionBudget,
  FiniteBlockCollapseUnionBudgetRequest,
} from './finite-block-collapse-union-budget.js';
export type FiniteBlockCollapseUnionBudgetReport = ReturnType<
  typeof certifyFiniteBlockCollapseUnionBudget
>;
/** Independently check partition, all local bounds, integer containment
 * and global budget. Use a common denominator for the sum, not producer's
 * incremental capped union. A local subset replay cap withholds admission. */
export function verifyFiniteBlockCollapseUnionBudget(
  input: FiniteBlockCollapseUnionBudgetRequest,
  claimed: FiniteBlockCollapseUnionBudgetReport,
  maxSubsetsPerBlock: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubitFailureUpperBounds.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(b, 1, 4096) ||
    !safe(r.circuitCollapseThreshold, 1, n) ||
    !safe(r.blocks.length, 1, n) ||
    !safe(maxSubsetsPerBlock, 1, 65536)
  )
    throw new RangeError('Invalid finite union budget replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, b),
    budget = f(r.circuitRiskBudget),
    flat = r.blocks.flatMap((x) => x.qubits).sort((a, x) => a - x);
  if (
    flat.length !== n ||
    flat.some((x, i) => x !== i) ||
    new Set(r.blocks.map((x) => x.id)).size !== r.blocks.length ||
    r.blocks.some(
      (x) =>
        typeof x.id !== 'string' || !x.id.trim() || !safe(x.collapseThreshold, 1, x.qubits.length),
    )
  )
    throw new RangeError('Invalid block partition');
  if (c.rows.length !== r.blocks.length) return mismatch('missing block proof');
  try {
    const bounds: ExactProbability[] = [];
    let allShares = true,
      noncollapse = 0;
    for (const [i, block] of r.blocks.entries()) {
      const row = c.rows[i]!,
        local = verifyFiniteDependenceRobustCollapseBound(
          {
            qubitFailureUpperBounds: block.qubits.map((q) => r.qubitFailureUpperBounds[q]!),
            collapseThreshold: block.collapseThreshold,
            maxIntegerBits: b,
          },
          row.local,
          maxSubsetsPerBlock,
        );
      if (!local.certificate)
        return { status: 'local-collapse-replay-withheld' as const, certificate: null };
      const bound = f(local.certificate.robustBound),
        share = exactProbability(budget.p * BigInt(block.qubits.length), budget.q * BigInt(n), b),
        within = bound.p * share.q <= share.p * bound.q;
      if (
        JSON.stringify([
          row.blockId,
          row.qubits,
          row.threshold,
          row.share,
          row.withinProportionalShare,
        ]) !==
        JSON.stringify([
          block.id,
          block.qubits,
          block.collapseThreshold,
          serializeExactProbability(share),
          within,
        ])
      )
        return mismatch('local share or block identity mismatch');
      bounds.push(bound);
      allShares &&= within;
      noncollapse += block.collapseThreshold - 1;
    }
    const gcd = (a: bigint, d: bigint) => {
        while (d !== 0n) {
          const t = a % d;
          a = d;
          d = t;
        }
        return a;
      },
      denom = bounds.reduce((d, x) => (d / gcd(d, x.q)) * x.q, 1n);
    if (denom.toString(2).length > b)
      return { status: 'union-replay-integer-budget-exhausted' as const, certificate: null };
    const num = bounds.reduce((s, x) => s + x.p * (denom / x.q), 0n),
      union = num >= denom ? exactProbability(1n, 1n, b) : exactProbability(num, denom, b),
      containment = noncollapse < r.circuitCollapseThreshold,
      global = containment ? union : exactProbability(1n, 1n, b),
      admit = containment && global.p * budget.q <= budget.p * global.q,
      digest = createHash('sha256')
        .update(JSON.stringify([r, c.rows]))
        .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.maxFailuresWithoutBlockCollapse,
        c.eventContainment,
        c.allProportionalSharesSatisfied,
        c.blockUnionBound,
        c.circuitCollapseUpperBound,
        c.admitted,
        c.arbitraryCrossAndWithinBlockDependenceCovered,
      ]) !==
      JSON.stringify([
        digest,
        noncollapse,
        containment,
        allShares,
        serializeExactProbability(union),
        serializeExactProbability(global),
        admit,
        true,
      ])
    )
      return mismatch('union sum, containment or admission mismatch');
    return {
      status: 'verified-finite-block-collapse-union-budget' as const,
      certificate: {
        modelDigest: digest,
        circuitCollapseUpperBound: serializeExactProbability(global),
        admitted: admit,
        arbitraryCrossAndWithinBlockDependenceCovered: true as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return { status: 'union-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
