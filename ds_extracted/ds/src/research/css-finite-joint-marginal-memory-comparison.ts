import { compileMemoryJointDistribution } from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultDistribution } from './css-finite-joint-fault-distribution-replay.js';
import {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from './css-finite-joint-fault-memory-replay.js';
export interface CssFiniteJointMarginalMemoryComparisonRequest extends CssFiniteJointFaultMemoryRequest {
  readonly maxProductAtoms: number;
  readonly maxMemoryReplayTransitions: number;
}
/** Negative control preserves each complete data and syndrome marginal
 * while deleting ONLY their cross-correlation. Both exact memory models
 * retain the same decoder, code and rounds and are independently replayed. */
export function compareCssFiniteJointMarginalMemory(
  input: CssFiniteJointMarginalMemoryComparisonRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-matched-correlated-versus-product-of-complete-marginals-memory-negative-control' as const;
  if (r.subsequentDistributions !== undefined)
    throw new RangeError(
      'This matched intervention currently requires a stationary original joint fault law',
    );
  if (!Number.isSafeInteger(r.maxProductAtoms) || r.maxProductAtoms < 1 || r.maxProductAtoms > 1024)
    throw new RangeError('Invalid joint marginal product atom cap');
  const original = compileMemoryJointDistribution(r.distribution, r.distributionAlgorithm).report;
  if (
    original.certificate === null ||
    verifyCssFiniteJointFaultDistribution(r.distribution, original, r.maxJointReplayWork)
      .certificate === null
  )
    return { status: 'joint-distribution-withheld' as const, scope, certificate: null };
  const c = original.certificate,
    den = BigInt(c.denominator),
    data = new Map<string, bigint>(),
    syndrome = new Map<string, bigint>();
  for (const atom of c.atoms) {
    const w = BigInt(atom.numerator);
    data.set(atom.data, (data.get(atom.data) ?? 0n) + w);
    syndrome.set(atom.syndrome, (syndrome.get(atom.syndrome) ?? 0n) + w);
  }
  const count = data.size * syndrome.size,
    productDen = den * den;
  if (count > r.maxProductAtoms)
    return { status: 'product-atom-budget-exhausted' as const, scope, certificate: null };
  if (productDen.toString(2).length > r.distribution.maxIntegerBits)
    return { status: 'product-integer-budget-exhausted' as const, scope, certificate: null };
  const outcomes = [...data].flatMap(([d, a]) =>
    [...syndrome].map(([s, b]) => ({ data: d, syndrome: s, numerator: (a * b).toString() })),
  );
  const product = {
    ...r.distribution,
    locations: [
      { id: 'matched-product-of-marginals', denominator: productDen.toString(), outcomes },
    ],
  };
  const independent = compileMemoryJointDistribution(product, r.distributionAlgorithm).report;
  if (
    independent.certificate === null ||
    verifyCssFiniteJointFaultDistribution(product, independent, r.maxJointReplayWork)
      .certificate === null
  )
    return { status: 'product-distribution-withheld' as const, scope, certificate: null };
  const matchedData = new Map<string, bigint>(),
    matchedSyndrome = new Map<string, bigint>();
  for (const atom of independent.certificate.atoms) {
    const w = BigInt(atom.numerator);
    matchedData.set(atom.data, (matchedData.get(atom.data) ?? 0n) + w);
    matchedSyndrome.set(atom.syndrome, (matchedSyndrome.get(atom.syndrome) ?? 0n) + w);
  }
  if (
    matchedData.size !== data.size ||
    matchedSyndrome.size !== syndrome.size ||
    [...data].some(([k, v]) => matchedData.get(k) !== v * den) ||
    [...syndrome].some(([k, v]) => matchedSyndrome.get(k) !== v * den)
  )
    throw new Error('Product control failed exact marginal preservation');
  const arms = [
    { name: 'original-correlated', distribution: r.distribution },
    { name: 'product-of-marginals', distribution: product },
  ].map((x) => {
    const request = {
        distribution: x.distribution,
        memory: r.memory,
        maxJointReplayWork: r.maxJointReplayWork,
        ...(r.distributionAlgorithm === undefined
          ? {}
          : { distributionAlgorithm: r.distributionAlgorithm }),
      },
      memory = evaluateCssFiniteJointFaultMemory(request),
      replay = verifyCssFiniteJointFaultMemory(request, memory, r.maxMemoryReplayTransitions);
    return { name: x.name, memory, replay };
  });
  if (arms.some((x) => x.memory.certificate === null || x.replay.certificate === null))
    return { status: 'matched-memory-withheld' as const, scope, certificate: null };
  const a = arms[0]!.memory.certificate!,
    b = arms[1]!.memory.certificate!;
  const diff = (
    x: { numerator: string; denominator: string },
    y: { numerator: string; denominator: string },
  ) => ({
    numerator: (
      BigInt(x.numerator) * BigInt(y.denominator) -
      BigInt(y.numerator) * BigInt(x.denominator)
    ).toString(),
    denominator: (BigInt(x.denominator) * BigInt(y.denominator)).toString(),
  });
  const rounds = a.rounds.map((x, i) => {
    const y = b.rounds[i]!;
    return {
      round: x.round,
      correlatedFailure: x.logicalFailure,
      productFailure: y.logicalFailure,
      correlatedMinusProduct: diff(x.logicalFailure, y.logicalFailure),
      correlatedFirstPassage: x.firstPassageTerminalFailure,
      productFirstPassage: y.firstPassageTerminalFailure,
      correlatedMinusProductCorrection: diff(
        x.expectedCorrectionWeight,
        y.expectedCorrectionWeight,
      ),
    };
  });
  return {
    status: 'compared-exact-finite' as const,
    scope,
    certificate: {
      originalDigest: c.modelDigest,
      productDigest: independent.certificate.modelDigest,
      dataAtoms: data.size,
      syndromeAtoms: syndrome.size,
      productAtoms: count,
      exactMarginalsPreserved: true as const,
      arms,
      rounds,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
