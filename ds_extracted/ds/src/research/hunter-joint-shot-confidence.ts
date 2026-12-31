import { parseExactProbabilityFraction } from './exact-probability.js';
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';
export interface HunterJointShotConfidenceRequest {
  readonly modelId: string;
  readonly eventIds: readonly string[];
  readonly shots: ReadonlyArray<{
    readonly id: string;
    readonly occurredEventIds: readonly string[];
  }>;
  readonly selectedPairs: ReadonlyArray<{
    readonly firstEventId: string;
    readonly secondEventId: string;
  }>;
  readonly alphaPerEndpoint: { readonly numerator: string; readonly denominator: string };
  readonly maximumFamilyAlpha: { readonly numerator: string; readonly denominator: string };
  readonly gridBits: number;
  readonly targetRiskUpperUnits: number;
  readonly maxIntegerBits: number;
  readonly maximumWork: number;
  readonly assumption: 'fixed-iid-joint-event-outcome-shots';
}
/** Simultaneous exact Clopper-Pearson-style dyadic upper marginals and
 * lower intersections from complete joint IID shot records. Use Bonferroni
 * across endpoints, then optimize the Hunter tree; no intra-shot independence. */
export function certifyHunterJointShotConfidence(input: HunterJointShotConfidenceRequest) {
  const r = structuredClone(input),
    scope = 'conditional-IID-joint-event-shot-Hunter-confidence-bound' as const,
    n = r.eventIds.length,
    N = r.shots.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !r.modelId ||
    !Object.is(r.assumption, 'fixed-iid-joint-event-outcome-shots') ||
    !safe(n, 1, 64) ||
    !safe(N, 1, 2048) ||
    !safe(r.gridBits, 8, 29) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maximumWork, 1, 5000000) ||
    new Set(r.eventIds).size !== n ||
    r.eventIds.some((x) => !x) ||
    new Set(r.shots.map((x) => x.id)).size !== N ||
    r.selectedPairs.length > (n * (n - 1)) / 2
  )
    throw new RangeError('Invalid finite joint event shot request');
  const D = 2 ** r.gridBits;
  if (!safe(r.targetRiskUpperUnits, 0, D)) throw new RangeError('Invalid confidence risk target');
  const alpha = parseExactProbabilityFraction(
      r.alphaPerEndpoint.numerator,
      r.alphaPerEndpoint.denominator,
      r.maxIntegerBits,
    ),
    family = parseExactProbabilityFraction(
      r.maximumFamilyAlpha.numerator,
      r.maximumFamilyAlpha.denominator,
      r.maxIntegerBits,
    ),
    endpointCount = n + r.selectedPairs.length;
  if (
    alpha.p <= 0n ||
    alpha.p >= alpha.q ||
    family.p <= 0n ||
    family.p >= family.q ||
    BigInt(endpointCount) * alpha.p * family.q > family.p * alpha.q
  )
    throw new RangeError('Joint event confidence budget exceeded');
  const ids = new Map(r.eventIds.map((x, i) => [x, i])),
    key = (a: number, b: number) => (a < b ? a + ':' + b : b + ':' + a),
    seen = new Set<string>(),
    pairs = [];
  for (const p of r.selectedPairs) {
    const i = ids.get(p.firstEventId),
      j = ids.get(p.secondEventId);
    if (i === undefined || j === undefined || i === j || seen.has(key(i, j)))
      throw new RangeError('Invalid selected joint endpoint pair');
    seen.add(key(i, j));
    pairs.push({ i, j, p });
  }
  const workRequired = N * (n + pairs.length);
  if (workRequired > r.maximumWork)
    return { status: 'Hunter-confidence-shot-work-withheld' as const, scope, certificate: null };
  let work = workRequired;
  const counts = Array<number>(n).fill(0),
    intersections = Array<number>(pairs.length).fill(0);
  for (const shot of r.shots) {
    if (
      !shot.id ||
      new Set(shot.occurredEventIds).size !== shot.occurredEventIds.length ||
      shot.occurredEventIds.some((x) => !ids.has(x))
    )
      throw new RangeError('Invalid joint event shot identity');
    const occurred = new Set(shot.occurredEventIds);
    r.eventIds.forEach((id, i) => {
      if (occurred.has(id)) counts[i] = counts[i]! + 1;
    });
    pairs.forEach((p, i) => {
      if (occurred.has(r.eventIds[p.i]!) && occurred.has(r.eventIds[p.j]!))
        intersections[i] = intersections[i]! + 1;
    });
  }
  const invert = (x: number) => {
    if (work >= r.maximumWork) return null;
    const b = invertExactBinomialLowerBracket(
      N,
      x,
      alpha,
      r.gridBits,
      r.maxIntegerBits,
      r.maximumWork - work,
    );
    if (!b) return null;
    work += b.requiredWork;
    return {
      lower: String(b.lower),
      adjacentUpper: String(b.adjacentUpper),
      denominator: String(b.denominator),
      lowerTailNumerator: b.lowerTailNumerator === null ? null : String(b.lowerTailNumerator),
      upperTailNumerator: b.upperTailNumerator === null ? null : String(b.upperTailNumerator),
      tailDenominator: b.tailDenominator === null ? null : String(b.tailDenominator),
      requiredWork: b.requiredWork,
    };
  };
  const marginals = [];
  for (const [i, count] of counts.entries()) {
    const bracket = invert(N - count);
    if (!bracket)
      return {
        status: 'Hunter-confidence-endpoint-work-withheld' as const,
        scope,
        certificate: null,
      };
    marginals.push({
      eventId: r.eventIds[i]!,
      count,
      complementBracket: bracket,
      upperUnits: D - Number(bracket.lower),
    });
  }
  const weightedPairs = new Map<string, number>(),
    pairBounds = [];
  for (const [i, p] of pairs.entries()) {
    const bracket = invert(intersections[i]!);
    if (!bracket)
      return {
        status: 'Hunter-confidence-endpoint-work-withheld' as const,
        scope,
        certificate: null,
      };
    const lowerUnits = Number(bracket.lower);
    if (lowerUnits > Math.min(marginals[p.i]!.upperUnits, marginals[p.j]!.upperUnits))
      return {
        status: 'Hunter-confidence-inconsistent-endpoints-withheld' as const,
        scope,
        certificate: null,
      };
    weightedPairs.set(key(p.i, p.j), lowerUnits);
    pairBounds.push({
      firstEventId: p.p.firstEventId,
      secondEventId: p.p.secondEventId,
      count: intersections[i]!,
      bracket,
      lowerUnits,
    });
  }
  const edges = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) edges.push({ i, j, weight: weightedPairs.get(key(i, j)) ?? 0 });
  edges.sort((a, b) => b.weight - a.weight || a.i - b.i || a.j - b.j);
  const parent = Array.from({ length: n }, (_, i) => i),
    root = (i: number) => {
      while (parent[i] !== i) i = parent[i]!;
      return i;
    },
    tree = [];
  let credit = 0;
  for (const e of edges) {
    if (++work > r.maximumWork)
      return { status: 'Hunter-confidence-tree-work-withheld' as const, scope, certificate: null };
    const i = root(e.i),
      j = root(e.j);
    if (i === j) continue;
    parent[i] = j;
    credit += e.weight;
    tree.push({
      firstEventId: r.eventIds[e.i]!,
      secondEventId: r.eventIds[e.j]!,
      intersectionLowerUnits: e.weight,
    });
    if (tree.length === n - 1) break;
  }
  const boole = marginals.reduce((s, x) => s + x.upperUnits, 0),
    refined = boole - credit;
  if (refined < 0)
    return {
      status: 'Hunter-confidence-inconsistent-endpoints-withheld' as const,
      scope,
      certificate: null,
    };
  const allocated = parseExactProbabilityFraction(
    String(BigInt(endpointCount) * alpha.p),
    String(alpha.q),
    r.maxIntegerBits,
  );
  return {
    status: 'certified-conditional-Hunter-joint-shot-confidence' as const,
    scope,
    certificate: {
      marginals,
      pairBounds,
      tree,
      denominator: D,
      booleUpperUnits: Math.min(D, boole),
      hunterUpperUnits: Math.min(D, refined),
      targetEstablished: Math.min(D, refined) <= r.targetRiskUpperUnits,
      simultaneousConfidenceLower: {
        numerator: String(allocated.q - allocated.p),
        denominator: String(allocated.q),
      },
      independenceWithinShotAssumed: false as const,
      physicalShotProvenanceAuthenticated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
