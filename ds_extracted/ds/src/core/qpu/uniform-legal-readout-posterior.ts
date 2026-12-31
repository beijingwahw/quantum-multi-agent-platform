import { createHash } from 'node:crypto';
import {
  validateAssignmentProblem,
  isValidAssignment,
  type AssignmentProblem,
} from '../quantum-optimizer.js';
import { hammingBlockCosts } from './readout-mitigation.js';
import { validateObservedShotCounts } from './observed-shot-evidence.js';
import { type QpuSampleSet } from './quantum-backend.js';
import { snapshotAssignmentProblem } from './exact-assignment-welfare.js';
import {
  exactProbability,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability as P,
} from '../../research/exact-probability.js';
/** A separate uniform-legal-prior Bayesian reference. Does not change the
 * reverse-likelihood estimator or substitute inferred results for raw shots. */
export interface UniformLegalReadoutOptions {
  readonly contextId: string;
  readonly flipNumerator: number;
  readonly flipDenominator: number;
  readonly candidates: ReadonlyArray<readonly number[]>;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxIntegerBits: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
function positive(x: number) {
  return Number.isSafeInteger(x) && x > 0;
}
export function inferUniformLegalReadoutPosterior(
  input: AssignmentProblem,
  samples: QpuSampleSet,
  o: UniformLegalReadoutOptions,
) {
  const {
    contextId,
    flipNumerator: fn,
    flipDenominator: fd,
    maxStates,
    maxTransitions,
    maxIntegerBits: bits,
  } = o;
  const problem = snapshotAssignmentProblem(input);
  validateAssignmentProblem(problem);
  const m = problem.taskIds.length,
    n = problem.agentIds.length;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    m > n ||
    n > 64 ||
    !Number.isSafeInteger(fn) ||
    fn < 0 ||
    !positive(fd) ||
    2n * BigInt(fn) > BigInt(fd) ||
    !positive(maxStates) ||
    maxStates > 200000 ||
    !positive(maxTransitions) ||
    maxTransitions > 10000000 ||
    !positive(bits) ||
    bits > 65536 ||
    !isArray(o.candidates) ||
    o.candidates.length === 0 ||
    o.candidates.length > 4096
  )
    throw new RangeError('Invalid bounded uniform legal readout reference');
  const candidates = Array.from(o.candidates, (c) => {
    if (!isArray(c) || !isValidAssignment(problem, Array.from(c)))
      throw new RangeError('Invalid legal posterior candidate');
    return Array.from(c);
  });
  if (new Set(candidates.map((c) => c.join(','))).size !== candidates.length)
    throw new RangeError('Duplicate posterior candidate');
  const total = validateObservedShotCounts(samples, 'uniformLegalReadoutPosterior', m * n);
  if ((samples.embeddingEvidence?.brokenChainOccurrences ?? 0) > 0)
    throw new RangeError('Logical readout model cannot infer rejected physical chains');
  const cache = new Map<string, { costs: number[][]; count: number }>();
  for (let i = 0; i < samples.spins.length; i++) {
    const spins = samples.spins[i]!,
      count = samples.occurrences[i]!;
    const costs = hammingBlockCosts(problem, spins);
    if (count === 0) continue;
    const key = spins.join(',');
    const old = cache.get(key);
    if (old === undefined) cache.set(key, { costs, count });
    else old.count += count;
  }
  const check = (v: bigint) => {
    if (v.toString(2).length > bits)
      throw new RangeError('Readout posterior integer budget exceeded');
    return v;
  };
  const F = BigInt(fn),
    G = BigInt(fd - fn);
  const weights = Array.from({ length: n + 1 }, (_, d) =>
    check(F ** BigInt(d) * G ** BigInt(n - d)),
  );
  const zero: P = { p: 0n, q: 1n };
  const totals: P[] = candidates.map(() => zero);
  let contradicted = 0,
    processed = 0,
    transitions = 0,
    peakStates = 0;
  const evidence = [];
  for (const [spinKey, { costs, count }] of cache) {
    const observationDigest = createHash('sha256').update(spinKey).digest('hex');
    let states = new Map<bigint, bigint>([[0n, 1n]]);
    peakStates = Math.max(peakStates, 1);
    for (let t = 0; t < m; t++) {
      const next = new Map<bigint, bigint>();
      for (const [used, mass] of states)
        for (let a = 0; a < n; a++) {
          if (transitions === maxTransitions)
            throw new RangeError('Readout posterior transition budget exceeded');
          transitions++;
          const bit = 1n << BigInt(a);
          if (problem.ineligible[t]![a] || (used & bit) !== 0n) continue;
          const w = weights[costs[t]![a]!]!;
          if (w === 0n) continue;
          const key = used | bit;
          if (!next.has(key) && next.size === maxStates)
            throw new RangeError('Readout posterior state budget exceeded');
          next.set(key, check((next.get(key) ?? 0n) + mass * w));
        }
      peakStates = Math.max(peakStates, next.size);
      states = next;
    }
    const normalizer = check([...states.values()].reduce((sum, v) => sum + v, 0n));
    if (normalizer === 0n) {
      contradicted += count;
      evidence.push({ observationDigest, count, normalizerNumerator: '0', candidateMass: null });
      continue;
    }
    let mass = 0n;
    const row = candidates.map((c, i) => {
      let w = 1n;
      for (let t = 0; t < m; t++) w = check(w * weights[costs[t]![c[t]!]!]!);
      mass = check(mass + w);
      totals[i] = addExactProbability(
        totals[i]!,
        exactProbability(w * BigInt(count), normalizer * BigInt(total), bits),
        bits,
      );
      return serializeExactProbability(exactProbability(w, normalizer, bits));
    });
    if (mass > normalizer) throw new Error('Candidate posterior mass exceeds legal normalization');
    evidence.push({
      observationDigest,
      count,
      normalizerNumerator: normalizer.toString(),
      candidateMass: serializeExactProbability(exactProbability(mass, normalizer, bits)),
      candidatePosteriors: row,
    });
    processed += count;
  }
  const observedCandidateMass = totals.reduce((v, p) => addExactProbability(v, p, bits), zero);
  const result = candidates.map((assignment, i) => ({
    assignment,
    allShotWeightedPosterior: serializeExactProbability(totals[i]!),
    compatibleShotWeightedPosterior:
      processed === 0
        ? null
        : serializeExactProbability(
            exactProbability(totals[i]!.p * BigInt(total), totals[i]!.q * BigInt(processed), bits),
          ),
  }));
  const contextDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        taskIds: problem.taskIds,
        agentIds: problem.agentIds,
        ineligible: problem.ineligible,
        fn,
        fd,
        candidates,
      }),
    )
    .digest('hex');
  return {
    contextDigest,
    scope: 'conditional-uniform-legal-prior' as const,
    status: contradicted === 0 ? ('complete' as const) : ('model-contradicted' as const),
    totalReads: total,
    compatibleReads: processed,
    zeroLikelihoodReads: contradicted,
    uniqueObservedRows: cache.size,
    transitions,
    peakStates,
    realHardwareDeclaration: samples.realHardware,
    executionOrigin: samples.executionOrigin ?? 'legacy-adapter',
    candidates: result,
    allShotCandidatePosteriorMass: serializeExactProbability(observedCandidateMass),
    rowEvidence: evidence,
  };
}
