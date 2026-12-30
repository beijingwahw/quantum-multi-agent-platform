import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { certifyFiniteDependenceRobustCollapseBound } from './finite-dependence-robust-collapse-bound.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FiniteBlockCollapseUnionBudgetRequest {
  readonly qubitFailureUpperBounds: readonly Fraction[];
  readonly blocks: ReadonlyArray<{
    readonly id: string;
    readonly qubits: readonly number[];
    readonly collapseThreshold: number;
  }>;
  readonly circuitCollapseThreshold: number;
  readonly circuitRiskBudget: Fraction;
  readonly maxIntegerBits: number;
}
/** Finite circuit-collapse certificate (arXiv:2612.42282 Theorem 4).
 * Check exact integer event containment, local robust marginal bounds,
 * proportional budget shares, and the global union independently.
 * No cross-block or intra-block independence is required. */
export function certifyFiniteBlockCollapseUnionBudget(
  input: FiniteBlockCollapseUnionBudgetRequest,
) {
  const r = structuredClone(input),
    n = r.qubitFailureUpperBounds.length,
    bits = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(bits, 1, 4096) ||
    !safe(r.circuitCollapseThreshold, 1, n) ||
    !safe(r.blocks.length, 1, n)
  )
    throw new RangeError('Invalid finite block collapse budget');
  const scope =
      'finite-circuit-collapse-union-certificate-arbitrary-dependence-marginal-bounds' as const,
    ids = new Set<string>(),
    qubits = new Set<number>();
  for (const block of r.blocks) {
    if (
      typeof block.id !== 'string' ||
      !block.id.trim() ||
      ids.has(block.id) ||
      !safe(block.qubits.length, 1, n) ||
      !safe(block.collapseThreshold, 1, block.qubits.length)
    )
      throw new RangeError('Invalid block identity or threshold');
    ids.add(block.id);
    for (const q of block.qubits) {
      if (!safe(q, 0, n - 1) || qubits.has(q))
        throw new RangeError('Invalid or overlapping block qubit');
      qubits.add(q);
    }
  }
  if (qubits.size !== n) throw new RangeError('Logical qubit partition is incomplete');
  const f = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits),
    budget = f(r.circuitRiskBudget),
    one = exactProbability(1n, 1n, bits),
    cmp = (a: ExactProbability, c: ExactProbability) => a.p * c.q - c.p * a.q,
    capAdd = (a: ExactProbability, c: ExactProbability) => {
      const num = a.p * c.q + c.p * a.q,
        den = a.q * c.q;
      return num >= den ? one : exactProbability(num, den, bits);
    };
  try {
    const maxFailuresWithoutBlockCollapse = r.blocks.reduce(
        (s, x) => s + x.collapseThreshold - 1,
        0,
      ),
      eventContainment = maxFailuresWithoutBlockCollapse < r.circuitCollapseThreshold;
    let union = exactProbability(0n, 1n, bits);
    const rows = [];
    for (const block of r.blocks) {
      const local = certifyFiniteDependenceRobustCollapseBound({
        qubitFailureUpperBounds: block.qubits.map((q) => r.qubitFailureUpperBounds[q]!),
        collapseThreshold: block.collapseThreshold,
        maxIntegerBits: bits,
      });
      if (!local.certificate)
        return { status: 'block-collapse-risk-withheld' as const, scope, certificate: null };
      const bound = f(local.certificate.robustBound),
        share = exactProbability(
          budget.p * BigInt(block.qubits.length),
          budget.q * BigInt(n),
          bits,
        );
      union = capAdd(union, bound);
      rows.push({
        blockId: block.id,
        qubits: block.qubits,
        threshold: block.collapseThreshold,
        local,
        share: serializeExactProbability(share),
        withinProportionalShare: cmp(bound, share) <= 0n,
      });
    }
    const globalBound = eventContainment ? union : one,
      admitted = eventContainment && cmp(globalBound, budget) <= 0n;
    return {
      status: admitted
        ? ('certified-block-collapse-budget-feasible' as const)
        : ('certified-block-collapse-budget-not-admitted' as const),
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, rows]))
          .digest('hex'),
        maxFailuresWithoutBlockCollapse,
        eventContainment,
        rows,
        allProportionalSharesSatisfied: rows.every((x) => x.withinProportionalShare),
        blockUnionBound: serializeExactProbability(union),
        circuitCollapseUpperBound: serializeExactProbability(globalBound),
        admitted,
        arbitraryCrossAndWithinBlockDependenceCovered: true as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return {
        status: 'block-collapse-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
