import { parseExactProbabilityFraction } from './exact-probability.js';
import type {
  HunterJointShotConfidenceRequest,
  certifyHunterJointShotConfidence,
} from './hunter-joint-shot-confidence.js';
export type HunterJointShotConfidenceReport = ReturnType<typeof certifyHunterJointShotConfidence>;
type Bracket = NonNullable<
  HunterJointShotConfidenceReport['certificate']
>['marginals'][number]['complementBracket'];
/** Independently reconstruct complete joint counts, verify adjacent exact
 * binomial tails by direct coefficient sums, and verify the maximum tree
 * using Prim rather than Kruskal. */
export function verifyHunterJointShotConfidence(
  input: HunterJointShotConfidenceRequest,
  claimed: HunterJointShotConfidenceReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.eventIds.length,
    N = r.shots.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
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
    throw new RangeError('Invalid joint confidence replay menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    D = 1n << BigInt(r.gridBits),
    alpha = parseExactProbabilityFraction(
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
    !safe(r.targetRiskUpperUnits, 0, Number(D)) ||
    alpha.p <= 0n ||
    alpha.p >= alpha.q ||
    family.p <= 0n ||
    family.p >= family.q ||
    BigInt(endpointCount) * alpha.p * family.q > family.p * alpha.q
  )
    throw new RangeError('Invalid joint confidence family allocation');
  const ids = new Map(r.eventIds.map((x, i) => [x, i])),
    seen = new Set<string>(),
    pairs = [];
  for (const x of r.selectedPairs) {
    const i = ids.get(x.firstEventId),
      j = ids.get(x.secondEventId);
    if (i === undefined || j === undefined || i === j)
      throw new RangeError('Invalid replay pair identity');
    const k = Math.min(i, j) + ':' + Math.max(i, j);
    if (seen.has(k)) throw new RangeError('Duplicate replay pair');
    seen.add(k);
    pairs.push({ i, j, x });
  }
  if (c.marginals.length !== n || c.pairBounds.length !== pairs.length || c.tree.length !== n - 1)
    return mismatch('complete endpoint or tree population differs');
  let work = N * (n + pairs.length);
  if (work > r.maximumWork)
    return { status: 'Hunter-confidence-replay-work-withheld' as const, certificate: null };
  const memberships = r.shots.map((shot) => {
    if (
      !shot.id ||
      new Set(shot.occurredEventIds).size !== shot.occurredEventIds.length ||
      shot.occurredEventIds.some((x) => !ids.has(x))
    )
      throw new RangeError('Invalid replay joint shot record');
    return new Set(shot.occurredEventIds);
  });
  function trace(x: number, b: Bracket) {
    if (x === 0)
      return (
        b.lower === '0' &&
        b.adjacentUpper === '0' &&
        b.denominator === String(D) &&
        b.lowerTailNumerator === null &&
        b.upperTailNumerator === null &&
        b.tailDenominator === null &&
        b.requiredWork === 0
      );
    const requiredWork = (r.gridBits + 2) * (Math.min(x, N - x + 1) + 2) + (x < N - x + 1 ? 0 : x),
      intermediateBits =
        N * r.gridBits +
        Math.max(alpha.q.toString(2).length, r.gridBits + Math.ceil(Math.log2(N + 1)) + 2) +
        2;
    work += requiredWork;
    if (work > r.maximumWork || intermediateBits > r.maxIntegerBits) return false;
    const wire = (s: string) =>
        typeof s === 'string' && s.length <= r.maxIntegerBits + 1 && /^(0|[1-9][0-9]*)$/.test(s)
          ? BigInt(s)
          : null,
      lo = wire(b.lower),
      hi = wire(b.adjacentUpper);
    if (
      lo === null ||
      hi === null ||
      lo < 0n ||
      hi > D ||
      hi - lo !== 1n ||
      b.denominator !== String(D) ||
      b.requiredWork !== requiredWork
    )
      return false;
    const denom = D ** BigInt(N);
    const tail = (p: bigint) => {
      let choose = 1n,
        sum = 0n;
      for (let j = 0; j <= N; j++) {
        if (j >= x) sum += choose * p ** BigInt(j) * (D - p) ** BigInt(N - j);
        if (j < N) choose = (choose * BigInt(N - j)) / BigInt(j + 1);
      }
      return sum;
    };
    const a = tail(lo),
      z = tail(hi);
    return (
      b.lowerTailNumerator === String(a) &&
      b.upperTailNumerator === String(z) &&
      b.tailDenominator === String(denom) &&
      a * alpha.q <= denom * alpha.p &&
      z * alpha.q > denom * alpha.p
    );
  }
  const upper: number[] = [],
    weights = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (const [i, id] of r.eventIds.entries()) {
    const count = memberships.filter((s) => s.has(id)).length,
      row = c.marginals[i]!;
    if (
      row.eventId !== id ||
      row.count !== count ||
      !trace(N - count, row.complementBracket) ||
      row.upperUnits !== Number(D) - Number(row.complementBracket.lower)
    )
      return mismatch('marginal endpoint replay differs');
    upper.push(row.upperUnits);
  }
  for (const [i, x] of pairs.entries()) {
    const count = memberships.filter(
        (s) => s.has(x.x.firstEventId) && s.has(x.x.secondEventId),
      ).length,
      row = c.pairBounds[i]!;
    if (
      row.firstEventId !== x.x.firstEventId ||
      row.secondEventId !== x.x.secondEventId ||
      row.count !== count ||
      !trace(count, row.bracket) ||
      row.lowerUnits !== Number(row.bracket.lower) ||
      row.lowerUnits > Math.min(upper[x.i]!, upper[x.j]!)
    )
      return mismatch('pair endpoint replay differs');
    weights[x.i]![x.j] = row.lowerUnits;
    weights[x.j]![x.i] = row.lowerUnits;
  }
  const adjacency = Array.from({ length: n }, () => [] as number[]),
    unique = new Set<string>();
  let credit = 0;
  for (const x of c.tree) {
    const i = ids.get(x.firstEventId),
      j = ids.get(x.secondEventId);
    if (i === undefined || j === undefined || i === j) return mismatch('invalid tree endpoints');
    const k = Math.min(i, j) + ':' + Math.max(i, j);
    if (unique.has(k) || x.intersectionLowerUnits !== weights[i]![j])
      return mismatch('tree pair credit differs');
    unique.add(k);
    credit += x.intersectionLowerUnits;
    adjacency[i]!.push(j);
    adjacency[j]!.push(i);
  }
  const seenNodes = new Set<number>(),
    stack = [0];
  while (stack.length) {
    const i = stack.pop()!;
    if (seenNodes.has(i)) continue;
    seenNodes.add(i);
    stack.push(...adjacency[i]!);
  }
  if (seenNodes.size !== n) return mismatch('claimed tree is disconnected');
  const chosen = new Set([0]),
    prim = weights[0]!.slice();
  let best = 0;
  for (let k = 1; k < n; k++) {
    let next = -1;
    for (let i = 0; i < n; i++) {
      if (++work > r.maximumWork)
        return { status: 'Hunter-confidence-replay-work-withheld' as const, certificate: null };
      if (!chosen.has(i) && (next < 0 || prim[i]! > prim[next]!)) next = i;
    }
    if (next < 0) return mismatch('maximum tree population missing');
    best += prim[next]!;
    chosen.add(next);
    for (let i = 0; i < n; i++) {
      if (++work > r.maximumWork)
        return { status: 'Hunter-confidence-replay-work-withheld' as const, certificate: null };
      if (!chosen.has(i)) prim[i] = Math.max(prim[i]!, weights[next]![i]!);
    }
  }
  const boole = upper.reduce((s, x) => s + x, 0),
    refined = Math.min(Number(D), boole - credit),
    allocated = parseExactProbabilityFraction(
      String(BigInt(endpointCount) * alpha.p),
      String(alpha.q),
      r.maxIntegerBits,
    );
  if (
    refined < 0 ||
    best !== credit ||
    JSON.stringify([
      p.status,
      p.scope,
      c.denominator,
      c.booleUpperUnits,
      c.hunterUpperUnits,
      c.targetEstablished,
      c.simultaneousConfidenceLower,
      c.independenceWithinShotAssumed,
      c.physicalShotProvenanceAuthenticated,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        'certified-conditional-Hunter-joint-shot-confidence',
        'conditional-IID-joint-event-shot-Hunter-confidence-bound',
        Number(D),
        Math.min(Number(D), boole),
        refined,
        refined <= r.targetRiskUpperUnits,
        { numerator: String(allocated.q - allocated.p), denominator: String(allocated.q) },
        false,
        false,
        false,
      ])
  )
    return mismatch('joint statistical Hunter bound or confidence differs');
  return {
    status: 'verified-conditional-Hunter-joint-shot-confidence' as const,
    certificate: {
      hunterUpperUnits: refined,
      denominator: Number(D),
      targetEstablished: refined <= r.targetRiskUpperUnits,
      simultaneousConfidenceLower: c.simultaneousConfidenceLower,
      hardwareExecuted: false as const,
    },
  };
}
