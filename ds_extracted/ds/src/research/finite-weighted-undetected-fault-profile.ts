import { createHash } from 'node:crypto';
export interface FiniteWeightedFaultProfileRequest {
  readonly detectorBitCount: number;
  readonly effectBitCount: number;
  /** Each declared mutually exclusive group offers zero or one event;
   * distinct groups combine by XOR. A binary independent atom is a
   * one-event group; no probability interpretation is implied. */
  readonly groups: ReadonlyArray<{
    readonly id: string;
    readonly events: ReadonlyArray<{
      readonly id: string;
      readonly detector: string;
      readonly effect: string;
      readonly weight: number | string;
    }>;
  }>;
  readonly maximumTransitions: number;
  readonly maximumStates: number;
  readonly maximumIndependentAssignments: number;
  readonly maximumIndependentWork: number;
  /** Null/omitted means all weights; positive threshold is strict. */
  readonly exclusiveProfileWeightThreshold?: number | string | null;
}
export interface FiniteWeightedFaultCostRow {
  readonly effect: string;
  readonly minimumWeight: string;
  readonly witness: ReadonlyArray<{ groupId: string; eventId: string }>;
}
const integer = (x: number | string) => {
  if (typeof x === 'number') {
    if (!Number.isSafeInteger(x) || x < 0) throw new RangeError('Invalid declared fault weight');
    return BigInt(x);
  }
  if (typeof x !== 'string' || x.length > 64 || !/^(0|[1-9][0-9]*)$/.test(x))
    throw new RangeError('Invalid declared bounded integer fault weight');
  return BigInt(x);
};
const bits = (x: string, n: number) => typeof x === 'string' && x.length === n && /^[01]*$/.test(x),
  mask = (x: string) => {
    let v = 0;
    for (const b of x) v = (v << 1) | (b === '1' ? 1 : 0);
    return v;
  },
  word = (x: number, n: number) => (n === 0 ? '' : x.toString(2).padStart(n, '0'));
/** Exact min-plus XOR dynamic program over original declared detector and
 * logical-effect words. Only detector-zero effects are compared, not
 * event probability or a full noisy Clifford-ZX diagram equivalence. */
export function certifyFiniteWeightedUndetectedFaultProfile(
  input: FiniteWeightedFaultProfileRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-XOR-grouped-weighted-undetected-fault-effect-minimum-profile' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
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
            !id(y.id) || !bits(y.detector, r.detectorBitCount) || !bits(y.effect, r.effectBitCount),
        ),
    )
  )
    throw new RangeError('Invalid finite declared weighted fault profile population');
  const limit =
    r.exclusiveProfileWeightThreshold == null ? null : integer(r.exclusiveProfileWeightThreshold);
  if (limit !== null && limit < 1n)
    throw new RangeError('Original exclusive profile threshold must be positive');
  const effectMask = (1 << r.effectBitCount) - 1,
    events = r.groups.map((g) =>
      g.events.map((e) => ({
        event: e,
        key: (mask(e.detector) << r.effectBitCount) | mask(e.effect),
        weight: integer(e.weight),
      })),
    );
  type Entry = { cost: bigint; choices: number[] };
  let dp = new Map<number, Entry>([[0, { cost: 0n, choices: [] }]]),
    transitions = 0,
    peak = 1;
  // Tie-break lexicographically by declared original group choice ordinal (none=-1).
  const earlier = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
    return false;
  };
  for (const g of events) {
    const needed = dp.size * (g.length + 1);
    if (transitions + needed > r.maximumTransitions)
      return {
        status: 'weighted-undetected-fault-profile-transition-work-withheld' as const,
        scope,
        certificate: null,
      };
    const next = new Map<number, Entry>();
    const place = (key: number, cost: bigint, choices: number[]) => {
      if (limit !== null && cost >= limit) return;
      const old = next.get(key);
      if (!old || cost < old.cost || (cost === old.cost && earlier(choices, old.choices)))
        next.set(key, { cost, choices });
    };
    for (const [key, v] of dp) {
      place(key, v.cost, [...v.choices, -1]);
      for (const [j, e] of g.entries()) {
        place(key ^ e.key, v.cost + e.weight, [...v.choices, j]);
        if (next.size > r.maximumStates)
          return {
            status: 'weighted-undetected-fault-profile-state-cap-withheld' as const,
            scope,
            certificate: null,
          };
      }
    }
    transitions += needed;
    if (next.size > r.maximumStates)
      return {
        status: 'weighted-undetected-fault-profile-state-cap-withheld' as const,
        scope,
        certificate: null,
      };
    peak = Math.max(peak, next.size);
    dp = next;
  }
  const rows: FiniteWeightedFaultCostRow[] = [...dp.entries()]
    .filter(([key]) => key >> r.effectBitCount === 0)
    .sort((a, b) => a[0] - b[0])
    .map(([key, v]) => ({
      effect: word(key & effectMask, r.effectBitCount),
      minimumWeight: String(v.cost),
      witness: v.choices.flatMap((choice, i) =>
        choice < 0 ? [] : [{ groupId: r.groups[i]!.id, eventId: r.groups[i]!.events[choice]!.id }],
      ),
    }));
  const certificate = {
    rows,
    visitedTransitions: transitions,
    peakStateCount: peak,
    exclusiveProfileWeightThreshold: limit === null ? null : String(limit),
    allDeclaredUndetectedEffectsBelowProfileThresholdCovered: true as const,
    fullPhysicalOrZXDiagramIdentificationEstablished: false as const,
    physicalNoiseProbabilityEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-finite-weighted-undetected-fault-profile' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
