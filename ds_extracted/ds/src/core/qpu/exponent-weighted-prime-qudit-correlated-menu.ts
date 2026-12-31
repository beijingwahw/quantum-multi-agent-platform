import { createHash } from 'node:crypto';
import {
  evaluateExponentWeightedPrimeQuditCorrelatedRound,
  type ExponentWeightedPrimeQuditCorrelatedRoundRequest,
} from '../../research/exponent-weighted-prime-qudit-correlated-round.js';
import { verifyExponentWeightedPrimeQuditCorrelatedRound } from '../../research/exponent-weighted-prime-qudit-correlated-round-replay.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ExponentWeightedPrimeQuditCorrelatedMenuRequest {
  readonly model: Omit<ExponentWeightedPrimeQuditCorrelatedRoundRequest, 'sourceBlocks'>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly sourceBlocks: ExponentWeightedPrimeQuditCorrelatedRoundRequest['sourceBlocks'];
  }>;
  readonly minimumAcceptance: Fraction;
  readonly maximumConditionalAverageLogicalError: Fraction;
  readonly maximumExpectedRawStatesPerOutput: Fraction;
  readonly maximumSourceBlocks: number;
  readonly maximumAggregateTransitions: number;
  readonly maxResourceIntegerBits: number;
}
/** Finite declared source-block wiring menu. Select least expected raw
 * cost only among independently verified correlation-preserving candidates
 * satisfying exact target error, acceptance and source-resource caps. */
export function selectExponentWeightedPrimeQuditCorrelatedMenu(
  input: ExponentWeightedPrimeQuditCorrelatedMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-correlation-preserving-weighted-qudit-source-menu' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    r.candidates.length < 1 ||
    r.candidates.length > 256 ||
    new Set(r.candidates.map((c) => c.id)).size !== r.candidates.length ||
    r.candidates.some((c) => typeof c.id !== 'string' || !c.id.trim()) ||
    !safe(r.maximumSourceBlocks, 1, 128) ||
    !safe(r.maximumAggregateTransitions, 1, 100000000) ||
    !safe(r.maxResourceIntegerBits, 1, 32768) ||
    !safe(r.model.maxTransitions, 1, 10000000) ||
    BigInt(r.candidates.length) * BigInt(r.model.maxTransitions) >
      BigInt(r.maximumAggregateTransitions)
  )
    throw new RangeError('Invalid correlated source menu or aggregate transition cap');
  const parse = (x: Fraction) => {
    const m = Math.ceil(r.maxResourceIntegerBits / 3) + 2;
    if (
      typeof x.numerator !== 'string' ||
      typeof x.denominator !== 'string' ||
      x.numerator.length > m ||
      x.denominator.length > m ||
      !/^(0|[1-9][0-9]*)$/.test(x.numerator) ||
      !/^[1-9][0-9]*$/.test(x.denominator)
    )
      throw new RangeError('Invalid exact source menu resource fraction');
    const n = BigInt(x.numerator),
      d = BigInt(x.denominator);
    if (
      n.toString(2).length > r.maxResourceIntegerBits ||
      d.toString(2).length > r.maxResourceIntegerBits
    )
      throw new RangeError('Source menu integer resource cap exceeded');
    return { n, d };
  };
  const min = parse(r.minimumAcceptance),
    maxError = parse(r.maximumConditionalAverageLogicalError),
    maxCost = parse(r.maximumExpectedRawStatesPerOutput),
    cmp = (a: { n: bigint; d: bigint }, b: { n: bigint; d: bigint }) => a.n * b.d - b.n * a.d;
  if (min.n > min.d || maxError.n > maxError.d)
    throw new RangeError('Invalid source menu probability caps');
  let selectedId: string | null = null,
    best: { n: bigint; d: bigint } | null = null;
  const proofs = [],
    rows = [];
  for (const candidate of r.candidates) {
    const request = { ...r.model, sourceBlocks: candidate.sourceBlocks };
    const proof = evaluateExponentWeightedPrimeQuditCorrelatedRound(request),
      replay = verifyExponentWeightedPrimeQuditCorrelatedRound(request, proof);
    if (!replay.valid)
      return {
        status: 'weighted-qudit-source-menu-proof-withheld' as const,
        scope,
        certificate: null,
      };
    proofs.push({ id: candidate.id, proof, replay });
    const acceptance = proof.acceptance === null ? null : parse(proof.acceptance),
      error =
        proof.conditionalAverageLogicalError === null
          ? null
          : parse(proof.conditionalAverageLogicalError),
      cost =
        proof.expectedRawStatesPerOutput === null ? null : parse(proof.expectedRawStatesPerOutput);
    const rejections = [];
    if (acceptance === null || acceptance.n === 0n || cmp(acceptance, min) < 0n)
      rejections.push('acceptance-cap');
    if (error === null || cmp(error, maxError) > 0n)
      rejections.push('conditional-logical-error-cap');
    if (cost === null || cmp(cost, maxCost) > 0n) rejections.push('expected-raw-states-cap');
    if (proof.sourceBlockCount > r.maximumSourceBlocks) rejections.push('source-block-cap');
    rows.push({
      id: candidate.id,
      acceptance: proof.acceptance,
      conditionalAverageLogicalError: proof.conditionalAverageLogicalError,
      expectedRawStatesPerOutput: proof.expectedRawStatesPerOutput,
      sourceBlocks: proof.sourceBlockCount,
      rejections,
    });
    if (rejections.length === 0 && cost !== null && (!best || cmp(cost, best) < 0n)) {
      best = cost;
      selectedId = candidate.id;
    }
  }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proofs, rows, selectedId]))
    .digest('hex');
  return {
    status: 'verified-weighted-qudit-correlated-source-menu-selection' as const,
    scope,
    certificate: {
      selectedId,
      rows,
      proofs,
      artifactDigest,
      hardwareExecuted: false as const,
      globalFactoryOptimumProved: false as const,
    },
  };
}
