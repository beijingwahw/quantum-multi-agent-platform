import { createHash } from 'node:crypto';
import { verifyExponentWeightedPrimeQuditCorrelatedRound } from '../../research/exponent-weighted-prime-qudit-correlated-round-replay.js';
import type {
  ExponentWeightedPrimeQuditCorrelatedMenuRequest,
  selectExponentWeightedPrimeQuditCorrelatedMenu,
} from './exponent-weighted-prime-qudit-correlated-menu.js';
export type ExponentWeightedPrimeQuditCorrelatedMenuReport = ReturnType<
  typeof selectExponentWeightedPrimeQuditCorrelatedMenu
>;
export function verifyExponentWeightedPrimeQuditCorrelatedMenu(
  input: ExponentWeightedPrimeQuditCorrelatedMenuRequest,
  claimed: ExponentWeightedPrimeQuditCorrelatedMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
    if (
      r.candidates.length < 1 ||
      r.candidates.length > 256 ||
      c.proofs.length !== r.candidates.length ||
      new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
      r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
      !safe(r.maximumSourceBlocks, 1, 128) ||
      !safe(r.maximumAggregateTransitions, 1, 100000000) ||
      !safe(r.maxResourceIntegerBits, 1, 32768) ||
      !safe(r.model.maxTransitions, 1, 10000000) ||
      BigInt(r.candidates.length) * BigInt(r.model.maxTransitions) >
        BigInt(r.maximumAggregateTransitions)
    )
      return mismatch('Original complete correlated menu bounds differ');
    const parse = (x: { numerator: string; denominator: string }) => {
      const m = Math.ceil(r.maxResourceIntegerBits / 3) + 2;
      if (
        typeof x.numerator !== 'string' ||
        typeof x.denominator !== 'string' ||
        x.numerator.length > m ||
        x.denominator.length > m ||
        !/^(0|[1-9][0-9]*)$/.test(x.numerator) ||
        !/^[1-9][0-9]*$/.test(x.denominator)
      )
        throw new Error('Invalid original source resource fraction');
      const n = BigInt(x.numerator),
        d = BigInt(x.denominator);
      if (
        n.toString(2).length > r.maxResourceIntegerBits ||
        d.toString(2).length > r.maxResourceIntegerBits
      )
        throw new Error('Original source menu integer cap exceeded');
      return [n, d] as const;
    };
    const min = parse(r.minimumAcceptance),
      maxError = parse(r.maximumConditionalAverageLogicalError),
      maxCost = parse(r.maximumExpectedRawStatesPerOutput);
    if (min[0] > min[1] || maxError[0] > maxError[1])
      return mismatch('Original probability cap differs');
    const rows = [],
      eligible: Array<{ id: string; index: number; n: bigint; d: bigint }> = [];
    for (let i = 0; i < r.candidates.length; i++) {
      const candidate = r.candidates[i]!,
        actual = c.proofs[i]!;
      if (actual.id !== candidate.id) return mismatch('Original source mapping identity differs');
      const replay = verifyExponentWeightedPrimeQuditCorrelatedRound(
        { ...r.model, sourceBlocks: candidate.sourceBlocks },
        actual.proof,
      );
      if (!replay.valid || JSON.stringify(replay) !== JSON.stringify(actual.replay))
        return mismatch('Original correlated source proof differs');
      const a = actual.proof,
        acc = a.acceptance === null ? null : parse(a.acceptance),
        error =
          a.conditionalAverageLogicalError === null
            ? null
            : parse(a.conditionalAverageLogicalError),
        cost = a.expectedRawStatesPerOutput === null ? null : parse(a.expectedRawStatesPerOutput);
      const rejections = [
        ...(acc === null || acc[0] === 0n || acc[0] * min[1] < min[0] * acc[1]
          ? ['acceptance-cap']
          : []),
        ...(error === null || error[0] * maxError[1] > maxError[0] * error[1]
          ? ['conditional-logical-error-cap']
          : []),
        ...(cost === null || cost[0] * maxCost[1] > maxCost[0] * cost[1]
          ? ['expected-raw-states-cap']
          : []),
        ...(a.sourceBlockCount > r.maximumSourceBlocks ? ['source-block-cap'] : []),
      ];
      if (rejections.length === 0 && cost !== null)
        eligible.push({ id: candidate.id, index: i, n: cost[0], d: cost[1] });
      rows.push({
        id: candidate.id,
        acceptance: a.acceptance,
        conditionalAverageLogicalError: a.conditionalAverageLogicalError,
        expectedRawStatesPerOutput: a.expectedRawStatesPerOutput,
        sourceBlocks: a.sourceBlockCount,
        rejections,
      });
    }
    eligible.sort((a, b) =>
      a.n * b.d < b.n * a.d ? -1 : a.n * b.d > b.n * a.d ? 1 : a.index - b.index,
    );
    const selectedId = eligible[0]?.id ?? null,
      artifactDigest = createHash('sha256')
        .update(JSON.stringify([r, c.proofs, rows, selectedId]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-weighted-qudit-correlated-source-menu-selection') ||
      !Object.is(p.scope, 'verified-finite-correlation-preserving-weighted-qudit-source-menu') ||
      JSON.stringify([
        c.selectedId,
        c.rows,
        c.artifactDigest,
        c.hardwareExecuted,
        c.globalFactoryOptimumProved,
      ]) !== JSON.stringify([selectedId, rows, artifactDigest, false, false])
    )
      return mismatch('Original correlated source ranking, exact resource caps or scope differs');
    return {
      status: 'verified-weighted-qudit-correlated-source-menu' as const,
      certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
