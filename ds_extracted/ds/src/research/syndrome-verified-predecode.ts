/** CoD-inspired, full-DEM commit/defer reference (arXiv:2612.34430v1, Eq. 10).
 * No network training, device accuracy or logical MAP claim. */
import {
  composeDetectorModel,
  type ComposedDetectorModelRequest,
} from './composed-detector-model.js';
import { gf2Rank } from './binary-linear.js';

export interface SyndromePredecodeRequest {
  readonly model: ComposedDetectorModelRequest;
  readonly expectedModelDigest: string;
  readonly executionId: string;
  readonly observedDetectors: readonly string[];
  /** Canonical composed mechanism order, bound to expectedModelDigest. */
  readonly posteriors: readonly number[];
  /** Only stochastic mechanism indices can be toggled by local repair. */
  readonly eligibleRepairIndices: readonly number[];
  readonly maxRepairFlips: number;
  readonly maxRepairCandidates: number;
  /** Opt in to provisional syndrome-only commitment despite logical ambiguity. */
  readonly allowSyndromeOnlyCommit?: boolean;
}

export function syndromeVerifiedPredecode(input: SyndromePredecodeRequest) {
  const model = composeDetectorModel(input.model),
    detectors = model.declaredDetectors,
    logical = model.declaredLogicalObservables,
    mechanisms = model.mechanisms;
  const validInt = (x: number, minimum: number, maximum: number) =>
    Number.isSafeInteger(x) && x >= minimum && x <= maximum;
  if (
    input.expectedModelDigest !== model.modelDigest ||
    typeof input.executionId !== 'string' ||
    !input.executionId.trim() ||
    detectors.length + logical.length > 1024 ||
    mechanisms.length > 512 ||
    input.posteriors.length !== mechanisms.length ||
    !validInt(input.maxRepairFlips, 0, 8) ||
    !validInt(input.maxRepairCandidates, 1, 100_000) ||
    input.eligibleRepairIndices.length > 32 ||
    (input.allowSyndromeOnlyCommit !== undefined &&
      typeof input.allowSyndromeOnlyCommit !== 'boolean')
  )
    throw new RangeError('Invalid or mismatched bounded predecoder context');
  const detectorIndex = new Map(detectors.map((id, i) => [id, i])),
    logicalIndex = new Map(logical.map((id, i) => [id, i]));
  const mask = (ids: readonly string[], index: Map<string, number>) => {
    const seen = new Set<string>();
    let out = 0n;
    for (const id of ids) {
      const i = index.get(id);
      if (i === undefined || seen.has(id))
        throw new RangeError('Unknown or duplicate syndrome identity');
      seen.add(id);
      out |= 1n << BigInt(i);
    }
    return out;
  };
  const observed = mask(input.observedDetectors, detectorIndex);
  const columns = mechanisms.map((m, i) => {
    const p = BigInt(m.probability.numerator),
      q = BigInt(m.probability.denominator),
      posterior = input.posteriors[i];
    if (posterior === undefined || !Number.isFinite(posterior) || posterior < 0 || posterior > 1)
      throw new RangeError('Invalid mechanism posterior');
    return {
      detector: mask(m.detectorIds, detectorIndex),
      logical: mask(m.logicalIds, logicalIndex),
      stochastic: p > 0n && p < q,
      forced: p === q,
      selected: p === q || (p > 0n && posterior >= 0.5),
      uncertainty: Math.abs(posterior - 0.5),
    };
  });
  const repairIndices = [...input.eligibleRepairIndices];
  if (
    new Set(repairIndices).size !== repairIndices.length ||
    repairIndices.some((i) => !validInt(i, 0, columns.length - 1) || !columns[i]!.stochastic)
  )
    throw new RangeError('Repair indices must identify distinct stochastic mechanisms');
  repairIndices.sort((a, b) => columns[a]!.uncertainty - columns[b]!.uncertainty || a - b);
  let initialDetector = 0n,
    initialLogical = 0n,
    forcedDetector = 0n;
  const initial: number[] = [];
  for (let i = 0; i < columns.length; i++) {
    const c = columns[i]!;
    if (c.forced) forcedDetector ^= c.detector;
    if (c.selected) {
      initial.push(i);
      initialDetector ^= c.detector;
      initialLogical ^= c.logical;
    }
  }
  const stochastic = columns.filter((c) => c.stochastic),
    h = stochastic.map((c) => c.detector),
    hl = stochastic.map((c) => c.detector | (c.logical << BigInt(detectors.length)));
  const detectorRank = gf2Rank(h),
    logicalAmbiguityDimension = gf2Rank(hl) - detectorRank,
    possible = gf2Rank([...h, observed ^ forcedDetector]) === detectorRank;
  const residual = observed ^ initialDetector;
  type SearchResult = { status: 'found'; indices: number[] } | { status: 'none' | 'budget' };
  let tried = 0;
  const walk = (
    start: number,
    remaining: number,
    changes: number[],
    parity: bigint,
  ): SearchResult => {
    if (remaining === 0) {
      if (tried >= input.maxRepairCandidates) return { status: 'budget' };
      tried++;
      return parity === residual ? { status: 'found', indices: [...changes] } : { status: 'none' };
    }
    for (let i = start; i <= repairIndices.length - remaining; i++) {
      const index = repairIndices[i]!;
      changes.push(index);
      const result = walk(i + 1, remaining - 1, changes, parity ^ columns[index]!.detector);
      changes.pop();
      if (result.status !== 'none') return result;
    }
    return { status: 'none' };
  };
  let search: SearchResult =
    residual === 0n ? { status: 'found', indices: [] } : { status: 'none' };
  if (possible && search.status === 'none')
    for (let weight = 1; weight <= Math.min(repairIndices.length, input.maxRepairFlips); weight++) {
      search = walk(0, weight, [], 0n);
      if (search.status !== 'none') break;
    }
  const found = search.status === 'found' ? search.indices : null;
  const exhausted = search.status === 'budget';
  const names = (bits: bigint, universe: readonly string[]) =>
    universe.filter((_, i) => (bits & (1n << BigInt(i))) !== 0n);
  let candidateIndices: number[] | null = null,
    logicalPrediction: readonly string[] | null = null;
  if (found !== null && possible) {
    const selection = new Set(initial);
    for (const i of found) {
      if (selection.has(i)) selection.delete(i);
      else selection.add(i);
    }
    candidateIndices = [...selection].sort((a, b) => a - b);
    // Independently replay the final selection against the entire model.
    let check = 0n,
      word = 0n;
    for (const i of candidateIndices) {
      check ^= columns[i]!.detector;
      word ^= columns[i]!.logical;
    }
    if (check !== observed) throw new Error('Internal full DEM residual verification failed');
    logicalPrediction = names(word, logical);
  }
  const status = !possible
    ? 'defer-impossible-syndrome'
    : exhausted
      ? 'defer-repair-budget'
      : candidateIndices === null
        ? 'defer-unrepaired'
        : logicalAmbiguityDimension === 0
          ? 'commit-logical-unique-under-model'
          : input.allowSyndromeOnlyCommit === true
            ? 'commit-syndrome-only-provisional'
            : 'defer-logical-ambiguity';
  return {
    executionId: input.executionId,
    contextId: model.contextId,
    modelDigest: model.modelDigest,
    observedDetectors: [...input.observedDetectors].sort(),
    initialMechanismIndices: initial,
    initialResidualDetectors: names(residual, detectors),
    initialLogicalPrediction: names(initialLogical, logical),
    repairIndices: found,
    repairCandidatesExamined: tried,
    candidateMechanismIndices: candidateIndices,
    candidateLogicalPrediction: logicalPrediction,
    fullSyndromeVerified: candidateIndices !== null,
    syndromePossibleUnderDeclaredIndependentSupport: possible,
    stochasticDetectorRank: detectorRank,
    logicalAmbiguityDimension,
    uniqueLogicalWordUnderDeclaredIndependentSupport: possible && logicalAmbiguityDimension === 0,
    status,
    logicalMAPCertified: false as const,
    physicalLogicalErrorCertified: false as const,
    backendSpeedupCertified: false as const,
  };
}
