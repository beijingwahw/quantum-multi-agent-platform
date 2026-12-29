import { createHash } from 'node:crypto';
import {
  parseBackendRetryFraction,
  type BackendRetryPortfolioRequest,
} from './backend-retry-portfolio.js';
import type { ConsensusResult } from '../core/qpu/cross-backend-consensus.js';
export interface BackendCalibrationObservation {
  readonly artifactId: string;
  readonly targetDigest: string;
  readonly contextId: string;
  readonly evidenceOrigin: BackendRetryPortfolioRequest['evidenceOrigin'];
  readonly armId: string;
  readonly trials: number;
  readonly successes: number;
}
type Scenario = BackendRetryPortfolioRequest['scenarios'][number];
export interface BackendCalibrationPosteriorRequest {
  readonly portfolio: Omit<BackendRetryPortfolioRequest, 'scenarios'> & {
    readonly perShotScenarios: ReadonlyArray<
      Omit<Scenario, 'probabilities'> & { readonly perShotProbabilities: Scenario['probabilities'] }
    >;
  };
  readonly observations: readonly BackendCalibrationObservation[];
  readonly maxPosteriorWork: number;
}
type F = { n: bigint; d: bigint };
const Z: F = { n: 0n, d: 1n },
  O: F = { n: 1n, d: 1n };
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const out = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
/** Discrete latent calibration update. The binomial combinatorial factors
 * cancel across scenarios for the same fixed observations. No fit to ambiguous
 * target counts, no claim of IID across marginal unconditioned trials. */
export function fitBackendCalibrationPosterior(input: BackendCalibrationPosteriorRequest) {
  const r = structuredClone(input),
    p = r.portfolio,
    bits = p.maxIntegerBits;
  if (
    typeof p.contextId !== 'string' ||
    !p.contextId.trim() ||
    typeof p.targetDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(p.targetDigest) ||
    !['measured', 'simulated', 'synthetic'].includes(p.evidenceOrigin) ||
    (p.criterion !== undefined &&
      !['posterior-mean', 'worst-positive-weight-scenario'].includes(p.criterion)) ||
    !nonneg(p.maxTimeTicks) ||
    !nonneg(p.maxShots) ||
    !pos(p.maxWork) ||
    p.maxWork > 10000000 ||
    !nonneg(p.targetSuccessNumerator) ||
    !pos(p.targetSuccessDenominator) ||
    p.targetSuccessNumerator > p.targetSuccessDenominator ||
    !pos(bits) ||
    bits > 65536 ||
    !pos(r.maxPosteriorWork) ||
    r.maxPosteriorWork > 10000000 ||
    !isArray(p.arms) ||
    p.arms.length < 1 ||
    p.arms.length > 12 ||
    !isArray(p.perShotScenarios) ||
    p.perShotScenarios.length < 1 ||
    p.perShotScenarios.length > 32 ||
    !isArray(r.observations) ||
    r.observations.length > 10000
  )
    throw new RangeError('Invalid bounded calibration posterior');
  let work = 0;
  const charge = () => {
    if (work === r.maxPosteriorWork) throw new RangeError('Calibration posterior work exhausted');
    work++;
  };
  function f(n: bigint, d = 1n): F {
    charge();
    if (n < 0n || d <= 0n) throw new RangeError('Invalid calibration fraction');
    const g = gcd(n, d),
      a = n / g,
      b = d / g;
    if (a.toString(2).length > bits || b.toString(2).length > bits)
      throw new RangeError('Calibration posterior integer budget exhausted');
    return { n: a, d: b };
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d),
    oneMinus = (a: F) => f(a.d - a.n, a.d);
  const pow = (a: F, n: number) => {
    let x = a,
      y = O,
      k = n;
    while (k > 0) {
      if (k % 2 === 1) y = mul(y, x);
      k = Math.floor(k / 2);
      if (k > 0) x = mul(x, x);
    }
    return y;
  };
  const parse = (n: number | string, d: number | string) => {
    const a = parseBackendRetryFraction(n, d, bits);
    return f(a.n, a.d);
  };
  const armIds = new Set<string>();
  for (const a of p.arms) {
    if (
      typeof a.id !== 'string' ||
      !a.id.trim() ||
      armIds.has(a.id) ||
      !pos(a.shots) ||
      a.shots > 1000000 ||
      !pos(a.timeTicks) ||
      !nonneg(a.maxAttempts) ||
      a.maxAttempts > 1000
    )
      throw new RangeError('Invalid calibration arm');
    armIds.add(a.id);
  }
  const artifacts = new Set<string>();
  for (const o of r.observations) {
    if (
      typeof o.artifactId !== 'string' ||
      !o.artifactId.trim() ||
      artifacts.has(o.artifactId) ||
      o.targetDigest !== p.targetDigest ||
      o.contextId !== p.contextId ||
      o.evidenceOrigin !== p.evidenceOrigin ||
      !armIds.has(o.armId) ||
      !pos(o.trials) ||
      o.trials > 1000000 ||
      !nonneg(o.successes) ||
      o.successes > o.trials
    )
      throw new RangeError('Invalid or mismatched calibration observation');
    artifacts.add(o.artifactId);
  }
  let priorSum = Z,
    normalizer = Z;
  const scenarioIds = new Set<string>();
  const rows = p.perShotScenarios.map((s) => {
    if (
      typeof s.id !== 'string' ||
      !s.id.trim() ||
      scenarioIds.has(s.id) ||
      !isArray(s.perShotProbabilities) ||
      s.perShotProbabilities.length !== p.arms.length
    )
      throw new RangeError('Invalid calibration scenario');
    scenarioIds.add(s.id);
    const weight = parse(s.weightNumerator, s.weightDenominator);
    priorSum = add(priorSum, weight);
    const probs = new Map<string, F>();
    for (const v of s.perShotProbabilities) {
      if (!armIds.has(v.armId) || probs.has(v.armId))
        throw new RangeError('Invalid calibration scenario arm');
      probs.set(v.armId, parse(v.successNumerator, v.successDenominator));
    }
    let mass = weight;
    for (const o of r.observations) {
      const v = probs.get(o.armId)!;
      mass = mul(mass, mul(pow(v, o.successes), pow(oneMinus(v), o.trials - o.successes)));
    }
    normalizer = add(normalizer, mass);
    return { id: s.id, mass, prior: weight, probs };
  });
  if (priorSum.n !== priorSum.d) throw new RangeError('Calibration priors must sum to one');
  if (normalizer.n === 0n)
    throw new RangeError('Calibration observations impossible under every declared scenario');
  const scenarios = rows.map((s) => {
    const posterior = f(s.mass.n * normalizer.d, s.mass.d * normalizer.n);
    return {
      id: s.id,
      weightNumerator: posterior.n.toString(),
      weightDenominator: posterior.d.toString(),
      probabilities: p.arms.map((a) => {
        const success = oneMinus(pow(oneMinus(s.probs.get(a.id)!), a.shots));
        return {
          armId: a.id,
          successNumerator: success.n.toString(),
          successDenominator: success.d.toString(),
        };
      }),
    };
  });
  const { perShotScenarios: _, ...rest } = p;
  const portfolio: BackendRetryPortfolioRequest = { ...rest, scenarios };
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    portfolio,
    observationCount: r.observations.length,
    posterior: scenarios.map((s) => ({
      scenarioId: s.id,
      probability: { numerator: s.weightNumerator, denominator: s.weightDenominator },
    })),
    relativeLikelihoodNormalizer: out(normalizer),
    work,
    scope: 'declared-finite-conditional-iid-calibration-posterior' as const,
    measuredCalibrationEstablished: false as const,
  };
}
/** Extract only unambiguous exact target counts already replayed by matched
 * consensus. Evidence origin remains a declared source attribute. */
export function calibrationObservationsFromConsensus(
  report: ConsensusResult,
  context: {
    artifactId: string;
    contextId: string;
    evidenceOrigin: BackendRetryPortfolioRequest['evidenceOrigin'];
  },
): BackendCalibrationObservation[] {
  const q = report.hardQuality;
  if (
    q?.status !== 'optimum-proved' ||
    !/^[a-f0-9]{64}$/.test(q.targetDigest) ||
    report.objectiveBinding?.status !== 'all-declared-match' ||
    typeof context.artifactId !== 'string' ||
    !context.artifactId.trim() ||
    typeof context.contextId !== 'string' ||
    !context.contextId.trim() ||
    !['measured', 'simulated', 'synthetic'].includes(context.evidenceOrigin)
  )
    throw new RangeError('Consensus lacks matched proven hard target evidence');
  const observed = new Map(report.perBackend.map((x) => [x.backend, x]));
  const ids = new Set<string>();
  let total = 0,
    successes = 0;
  const result = q.perBackend.map((x) => {
    const source = observed.get(x.backend);
    if (
      source === undefined ||
      ids.has(x.backend) ||
      x.guaranteedTargetOccurrences !== x.possibleTargetOccurrences ||
      !pos(x.totalOccurrences) ||
      !nonneg(x.guaranteedTargetOccurrences) ||
      x.guaranteedTargetOccurrences > x.totalOccurrences ||
      x.totalOccurrences !== source.validOccurrences + source.invalidOccurrences ||
      x.guaranteedTargetOccurrences > source.validOccurrences
    )
      throw new RangeError('Consensus target count population is ambiguous or mismatched');
    if (
      context.evidenceOrigin === 'measured' &&
      (source.declaredRealHardware !== true ||
        source.executionOrigin !== 'structured-provider-declared')
    )
      throw new RangeError('Consensus lacks declared provider hardware origin');
    if (context.evidenceOrigin !== 'measured' && source.declaredRealHardware === true)
      throw new RangeError('Consensus declared origin mismatch');
    ids.add(x.backend);
    total += x.totalOccurrences;
    successes += x.guaranteedTargetOccurrences;
    return {
      artifactId: JSON.stringify([context.artifactId, x.backend]),
      contextId: context.contextId,
      targetDigest: q.targetDigest,
      evidenceOrigin: context.evidenceOrigin,
      armId: x.backend,
      trials: x.totalOccurrences,
      successes: x.guaranteedTargetOccurrences,
    };
  });
  if (
    !Number.isSafeInteger(total) ||
    total !== q.fusedTotalOccurrences ||
    successes !== q.fusedGuaranteedTargetOccurrences ||
    successes !== q.fusedPossibleTargetOccurrences ||
    result.length !== report.perBackend.length
  )
    throw new RangeError('Consensus population mismatch');
  return result;
}
