/** Exact finite value of causal delayed-herald information vs inaccessible loss-time oracle. */
import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';

export interface DelayedHeraldInformationRiskRequest {
  readonly contextId: string;
  readonly features: ReadonlyArray<{ id: string; kind: 'causal' | 'oracle-only' }>;
  readonly logicalOrder: readonly string[];
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly probability: {
      readonly numerator: number | string;
      readonly denominator: number | string;
    };
    readonly logicalWord: string;
    readonly observations: ReadonlyArray<{
      readonly featureId: string;
      /** For a causal report null means never delivered within the declared model;
       * oracle-only labels are supplied but their physical availability must be null. */
      readonly value: string | null;
      readonly availableTick: number | null;
    }>;
  }>;
  readonly cutoffTicks: readonly number[];
  readonly maximumConditionalAverageRisk: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const valid = (n: number, a = 0, b = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= a && n <= b;
const gcd = (a: bigint, b: bigint): bigint => {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};

/** The Bayes risk averages over all observable groups; each chooses the
 * highest total logical-class mass. Include the observed delivery time and
 * explicit absence of not-yet-delivered features in the information set.
 * Oracle labels are never available to the causal arm. */
export function evaluateDelayedHeraldInformationRisk(input: DelayedHeraldInformationRiskRequest) {
  const r = structuredClone(input),
    bits = r.maxRationalBits;
  if (
    !id(r.contextId) ||
    !valid(bits, 1, 16384) ||
    !valid(r.maxWork, 1, 2_000_000) ||
    !valid(r.features.length, 1, 256) ||
    !valid(r.logicalOrder.length, 1, 128) ||
    !r.logicalOrder.every(id) ||
    new Set(r.logicalOrder).size !== r.logicalOrder.length ||
    !valid(r.scenarios.length, 1, 100000) ||
    !valid(r.cutoffTicks.length, 1, 1024) ||
    r.cutoffTicks.some((v, i) => !valid(v) || (i > 0 && v <= r.cutoffTicks[i - 1]!)) ||
    r.scenarios.length * r.features.length * (2 * r.cutoffTicks.length + 1) > r.maxWork
  )
    throw new RangeError('Invalid bounded delayed-herald information model');
  const target = parseExactProbabilityFraction(
    r.maximumConditionalAverageRisk.numerator,
    r.maximumConditionalAverageRisk.denominator,
    bits,
  );
  const featureMap = new Map<string, 'causal' | 'oracle-only'>();
  for (const f of r.features) {
    const kind: unknown = f.kind;
    if (!id(f.id) || featureMap.has(f.id) || (kind !== 'causal' && kind !== 'oracle-only'))
      throw new RangeError('Invalid or duplicate delayed-herald feature identity');
    featureMap.set(f.id, kind);
  }
  const scenarioIds = new Set<string>();
  let denominator = 1n;
  const scenarios = r.scenarios.map((s) => {
    if (
      !id(s.id) ||
      scenarioIds.has(s.id) ||
      typeof s.logicalWord !== 'string' ||
      s.logicalWord.length !== r.logicalOrder.length ||
      /[^01]/.test(s.logicalWord) ||
      s.observations.length !== featureMap.size
    )
      throw new RangeError('Invalid complete delayed-herald scenario');
    scenarioIds.add(s.id);
    const p = parseExactProbabilityFraction(
      s.probability.numerator,
      s.probability.denominator,
      bits,
    );
    denominator = (denominator / gcd(denominator, p.q)) * p.q;
    if (denominator.toString(2).length > bits)
      throw new RangeError('Delayed-herald joint rational bit budget exceeded');
    const seen = new Set<string>();
    const observed = s.observations
      .map((o) => {
        const kind = featureMap.get(o.featureId);
        if (
          kind === undefined ||
          seen.has(o.featureId) ||
          (kind === 'oracle-only'
            ? o.availableTick !== null || o.value === null || !id(o.value)
            : o.availableTick === null
              ? o.value !== null
              : !valid(o.availableTick) || o.value === null || !id(o.value))
        )
          throw new RangeError('Invalid complete causal or oracle-only observation');
        seen.add(o.featureId);
        return { ...o, kind };
      })
      .sort((a, b) => (a.featureId < b.featureId ? -1 : a.featureId > b.featureId ? 1 : 0));
    return { id: s.id, logicalWord: s.logicalWord, p, observed };
  });
  const masses = scenarios.map((s) => s.p.p * (denominator / s.p.q));
  if (masses.reduce((a, b) => a + b, 0n) !== denominator)
    throw new RangeError('Delayed-herald scenario probability must sum to one');
  const evaluate = (cutoff: number | null, includeOracleLabels = false) => {
    const groups = new Map<string, Map<string, bigint>>();
    for (let i = 0; i < scenarios.length; i++) {
      const s = scenarios[i]!,
        mass = masses[i]!;
      if (mass === 0n) continue;
      const key = JSON.stringify(
        s.observed.flatMap((o) => {
          if (cutoff === null || (includeOracleLabels && o.kind === 'oracle-only'))
            return [[o.featureId, o.availableTick, o.value]];
          return o.kind === 'causal' && o.availableTick !== null && o.availableTick <= cutoff
            ? [[o.featureId, o.availableTick, o.value]]
            : [];
        }),
      );
      let g = groups.get(key);
      if (g === undefined) {
        g = new Map();
        groups.set(key, g);
      }
      g.set(s.logicalWord, (g.get(s.logicalWord) ?? 0n) + mass);
    }
    let correct = 0n;
    for (const g of groups.values())
      correct += [...g.values()].reduce((a, b) => (a > b ? a : b), 0n);
    return { risk: denominator - correct, observationGroups: groups.size };
  };
  let previous = denominator,
    previousOracle = denominator;
  const causal = r.cutoffTicks.map((cutoffTick) => {
    const x = evaluate(cutoffTick),
      oracleAtCutoff = evaluate(cutoffTick, true);
    if (x.risk > previous) throw new Error('Nested causal information increased exact Bayes risk');
    if (oracleAtCutoff.risk > x.risk || oracleAtCutoff.risk > previousOracle)
      throw new Error('Restricted oracle information violated exact Bayes risk ordering');
    previous = x.risk;
    previousOracle = oracleAtCutoff.risk;
    return {
      cutoffTick,
      observationGroups: x.observationGroups,
      averageBayesRisk: serializeExactProbability(exactProbability(x.risk, denominator, bits)),
      riskTargetMet: x.risk * target.q <= target.p * denominator,
      sameCutoffOracleAverageBayesRisk: serializeExactProbability(
        exactProbability(oracleAtCutoff.risk, denominator, bits),
      ),
      causalInformationPenalty: serializeExactProbability(
        exactProbability(x.risk - oracleAtCutoff.risk, denominator, bits),
      ),
    };
  });
  const oracle = evaluate(null);
  if (oracle.risk > previousOracle)
    throw new Error('Full declared oracle cannot have greater Bayes risk than causal subset');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    causal,
    earliestEvaluatedCausalCutoffMeetingRisk:
      causal.find((x) => x.riskTargetMet)?.cutoffTick ?? null,
    fullDeclaredOracleAverageBayesRisk: serializeExactProbability(
      exactProbability(oracle.risk, denominator, bits),
    ),
    fullDeclaredOracleObservationGroups: oracle.observationGroups,
    oracleRiskTargetMet: oracle.risk * target.q <= target.p * denominator,
    nestedInformationMonotonicityVerified: true as const,
    declaredFiniteJointModelOnly: true as const,
    oracleInformationAvailableToCausalDecoder: false as const,
    hardwareAccuracyOrLearnedModelCertified: false as const,
  };
}
