import { createHash } from 'node:crypto';
import type {
  FiniteWeightedFaultProfileRequest,
  FiniteWeightedFaultCostRow,
  certifyFiniteWeightedUndetectedFaultProfile,
} from './finite-weighted-undetected-fault-profile.js';
export type FiniteWeightedUndetectedFaultProfileReport = ReturnType<
  typeof certifyFiniteWeightedUndetectedFaultProfile
>;
/** Independent full assignment replay (not min-plus optimization).
 * Enumerate original grouped choices and evaluate XOR effect/cost; the
 * separate reachable-state pass checks declared compressed work metrics. */
export function verifyFiniteWeightedUndetectedFaultProfile(
  input: FiniteWeightedFaultProfileRequest,
  claimed: FiniteWeightedUndetectedFaultProfileReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0,
      bits = (x: string, n: number) => typeof x === 'string' && x.length === n && /^[01]*$/.test(x),
      integer = (x: number | string) => {
        if (typeof x === 'number') {
          if (!Number.isSafeInteger(x) || x < 0)
            throw new RangeError('Invalid original fault weight');
          return BigInt(x);
        }
        if (typeof x !== 'string' || x.length > 64 || !/^(0|[1-9][0-9]*)$/.test(x))
          throw new RangeError('Invalid original fault weight');
        return BigInt(x);
      };
    if (
      !safe(r.detectorBitCount, 0, 20) ||
      !safe(r.effectBitCount, 1, 20) ||
      r.detectorBitCount + r.effectBitCount > 20 ||
      !safe(r.groups.length, 0, 128) ||
      !safe(r.maximumTransitions, 1, 5000000) ||
      !safe(r.maximumStates, 1, 65536) ||
      !safe(r.maximumIndependentAssignments, 1, 1048576) ||
      !safe(r.maximumIndependentWork, 1, 100000000) ||
      new Set(r.groups.map((x) => x.id)).size !== r.groups.length ||
      r.groups.some(
        (x) =>
          !id(x.id) ||
          !safe(x.events.length, 1, 256) ||
          new Set(x.events.map((y) => y.id)).size !== x.events.length ||
          x.events.some(
            (y) =>
              !id(y.id) ||
              !bits(y.detector, r.detectorBitCount) ||
              !bits(y.effect, r.effectBitCount),
          ),
      )
    )
      return mismatch('Original grouped weighted fault population invalid');
    const limit =
      r.exclusiveProfileWeightThreshold == null ? null : integer(r.exclusiveProfileWeightThreshold);
    if (limit !== null && limit < 1n)
      return mismatch('Original exclusive profile threshold must be positive');
    const assignments = r.groups.reduce((s, g) => s * BigInt(g.events.length + 1), 1n);
    if (
      limit === null &&
      (assignments > BigInt(r.maximumIndependentAssignments) ||
        assignments * BigInt(r.groups.length + 1) > BigInt(r.maximumIndependentWork))
    )
      return {
        status: 'independent-weighted-fault-assignment-work-withheld' as const,
        certificate: null,
      };
    const encode = (s: string) => (s.length ? parseInt(s, 2) : 0),
      groups = r.groups.map((g) =>
        g.events.map((e) => ({
          d: encode(e.detector),
          v: encode(e.effect),
          cost: integer(e.weight),
        })),
      );
    const prefixStates = Array.from({ length: groups.length + 1 }, () => new Set<number>()),
      minima = new Map<number, { cost: bigint; choices: number[] }>(),
      choices: number[] = [];
    let actualAssignments = 0n,
      visitedNodes = 0n,
      attemptedBranches = 0n,
      exhausted = false;
    function enumerate(i: number, d: number, e: number, cost: bigint): void {
      if (exhausted) return;
      visitedNodes++;
      if (visitedNodes + attemptedBranches > BigInt(r.maximumIndependentWork)) {
        exhausted = true;
        return;
      }
      if (limit !== null && cost >= limit) return;
      const prefix = prefixStates[i]!;
      prefix.add((d << r.effectBitCount) | e);
      if (prefix.size > r.maximumStates) {
        exhausted = true;
        return;
      }
      if (i === groups.length) {
        actualAssignments++;
        if (actualAssignments > BigInt(r.maximumIndependentAssignments)) {
          exhausted = true;
          return;
        }
        if (d === 0) {
          const old = minima.get(e);
          if (!old || cost < old.cost) minima.set(e, { cost, choices: [...choices] });
        }
        return;
      }
      attemptedBranches++;
      choices.push(-1);
      enumerate(i + 1, d, e, cost);
      choices.pop();
      for (const [j, v] of groups[i]!.entries()) {
        if (Object.is(exhausted, true)) break;
        attemptedBranches++;
        choices.push(j);
        enumerate(i + 1, d ^ v.d, e ^ v.v, cost + v.cost);
        choices.pop();
      }
    }
    enumerate(0, 0, 0, 0n);
    if (Object.is(exhausted, true))
      return {
        status: 'independent-weighted-fault-assignment-work-withheld' as const,
        certificate: null,
      };
    const visitedTransitions = groups.reduce(
        (s, g, i) => s + prefixStates[i]!.size * (g.length + 1),
        0,
      ),
      peakStateCount = prefixStates.reduce((s, v) => Math.max(s, v.size), 0);
    if (visitedTransitions > r.maximumTransitions)
      return mismatch('Original declared weighted fault transition cap exceeded');
    const rows: FiniteWeightedFaultCostRow[] = [...minima]
        .sort((a, b) => a[0] - b[0])
        .map(([effect, x]) => ({
          effect: effect.toString(2).padStart(r.effectBitCount, '0'),
          minimumWeight: String(x.cost),
          witness: x.choices.flatMap((j, i) =>
            j < 0 ? [] : [{ groupId: r.groups[i]!.id, eventId: r.groups[i]!.events[j]!.id }],
          ),
        })),
      expected = {
        rows,
        visitedTransitions,
        peakStateCount,
        exclusiveProfileWeightThreshold: limit === null ? null : String(limit),
        allDeclaredUndetectedEffectsBelowProfileThresholdCovered: true as const,
        fullPhysicalOrZXDiagramIdentificationEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-finite-weighted-undetected-fault-profile') ||
      !Object.is(
        p.scope,
        'finite-declared-XOR-grouped-weighted-undetected-fault-effect-minimum-profile',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact undetected effect minimum or reachable work differs');
    return {
      status: 'verified-finite-weighted-undetected-fault-profile' as const,
      certificate: {
        ...expected,
        artifactDigest: digest,
        independentAssignments: String(actualAssignments),
        independentVisitedNodes: String(visitedNodes),
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
