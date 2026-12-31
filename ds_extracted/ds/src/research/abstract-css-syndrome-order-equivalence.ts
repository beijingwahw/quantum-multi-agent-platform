import { createHash } from 'node:crypto';
import { oddParity, binaryMaskToRow, gf2Rank } from './binary-linear.js';
export interface AbstractCssSyndromeOrderEquivalenceRequest {
  readonly dataIds: readonly string[];
  readonly checks: ReadonlyArray<{
    readonly id: string;
    readonly basis: 'X' | 'Z';
    readonly dataIds: readonly string[];
  }>;
  readonly gateOrder: ReadonlyArray<{
    readonly id: string;
    readonly checkId: string;
    readonly dataId: string;
  }>;
  readonly maximumWork: number;
}
/** Exact equivalence of the abstract CNOT permutation to canonical CSS
 * extraction, not just observable equality. X ancillas control data;
 * Z ancillas are targets controlled by data. All X controls followed by
 * Z targets gives the same canonical block map iff CSS checks commute. */
export function certifyAbstractCssSyndromeOrderEquivalence(
  input: AbstractCssSyndromeOrderEquivalenceRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-abstract-CNOT-CSS-syndrome-order-canonical-permutation-equivalence' as const;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0,
    dataSet = new Set(r.dataIds),
    checkMap = new Map(r.checks.map((x) => [x.id, x]));
  if (
    !safe(r.dataIds.length, 1, 64) ||
    !safe(r.checks.length, 1, 128) ||
    !safe(r.gateOrder.length, 1, 4096) ||
    !safe(r.maximumWork, 1, 10000000) ||
    dataSet.size !== r.dataIds.length ||
    r.dataIds.some((x) => !id(x)) ||
    checkMap.size !== r.checks.length ||
    r.checks.some(
      (x) =>
        !id(x.id) ||
        dataSet.has(x.id) ||
        !['X', 'Z'].includes(x.basis) ||
        x.dataIds.length < 1 ||
        new Set(x.dataIds).size !== x.dataIds.length ||
        x.dataIds.some((d) => !dataSet.has(d)),
    ) ||
    new Set(r.gateOrder.map((x) => x.id)).size !== r.gateOrder.length ||
    new Set(r.gateOrder.map((x) => JSON.stringify([x.checkId, x.dataId]))).size !==
      r.gateOrder.length ||
    r.gateOrder.some((x) => !id(x.id) || !checkMap.get(x.checkId)?.dataIds.includes(x.dataId)) ||
    r.checks.reduce((s, x) => s + x.dataIds.length, 0) !== r.gateOrder.length
  )
    throw new RangeError('Invalid complete ordered abstract CSS CNOT manifest');
  const all = [...r.dataIds, ...r.checks.map((x) => x.id)],
    n = r.dataIds.length,
    N = all.length,
    bit = (x: string) => 1n << BigInt(all.indexOf(x)),
    x = r.checks.filter((x) => x.basis === 'X'),
    z = r.checks.filter((x) => x.basis === 'Z'),
    work =
      N * (r.gateOrder.length * 2 + r.checks.length * n + n) +
      x.length * z.length * (n * n + 2 * n + 2);
  if (work > r.maximumWork)
    return {
      status: 'abstract-CSS-order-work-withheld' as const,
      scope,
      requiredWork: work,
      certificate: null,
    };
  const masks = new Map(r.checks.map((x) => [x.id, x.dataIds.reduce((s, d) => s | bit(d), 0n)])),
    cssCommutes = x.every((a) => z.every((b) => !oddParity(masks.get(a.id)! & masks.get(b.id)!))),
    rankX = gf2Rank(x.map((v) => masks.get(v.id)!)),
    rankZ = gf2Rank(z.map((v) => masks.get(v.id)!));
  const gates = r.gateOrder.map((g) =>
    checkMap.get(g.checkId)!.basis === 'X'
      ? { control: g.checkId, target: g.dataId }
      : { control: g.dataId, target: g.checkId },
  );
  const columns = all.map((id, i) => {
    const state = 1n << BigInt(i);
    let actual = state,
      canonical = state;
    for (const g of gates) if (actual & bit(g.control)) actual ^= bit(g.target);
    for (const h of x) if (state & bit(h.id)) canonical ^= masks.get(h.id)!;
    for (const h of z) if (oddParity(state & masks.get(h.id)!)) canonical ^= bit(h.id);
    return {
      inputId: id,
      actualOutput: binaryMaskToRow(actual, N),
      canonicalOutput: binaryMaskToRow(canonical, N),
      matches: actual === canonical,
    };
  });
  const gateIndex = new Map(r.gateOrder.map((g, i) => [JSON.stringify([g.checkId, g.dataId]), i]));
  const crossing = x.flatMap((a) =>
    z.map((b) => {
      const common = a.dataIds.filter((d) => b.dataIds.includes(d)),
        xBeforeZ = common.filter(
          (d) =>
            gateIndex.get(JSON.stringify([a.id, d]))! < gateIndex.get(JSON.stringify([b.id, d]))!,
        );
      return {
        xCheck: a.id,
        zCheck: b.id,
        sharedDataCount: common.length,
        xBeforeZCount: xBeforeZ.length,
        unwantedAncillaCouplingParity: xBeforeZ.length % 2,
      };
    }),
  );
  const equivalent = cssCommutes && columns.every((c) => c.matches),
    digest = createHash('sha256')
      .update(JSON.stringify([r, all, columns, crossing, cssCommutes, rankX, rankZ]))
      .digest('hex');
  if (equivalent !== (cssCommutes && crossing.every((x) => x.unwantedAncillaCouplingParity === 0)))
    throw new Error('Original abstract CSS crossing parity and permutation do not agree');
  return {
    status: 'certified-abstract-CSS-syndrome-order-equivalence' as const,
    scope,
    requiredWork: work,
    certificate: {
      qubitOrder: all,
      columns,
      crossing,
      cssChecksCommute: cssCommutes,
      rankX,
      rankZ,
      logicalQubitsIfCss: cssCommutes ? n - rankX - rankZ : null,
      idealAbstractCnotPermutationEquivalent: equivalent,
      artifactDigest: digest,
      physicalPulseScheduleEstablished: false as const,
      circuitDistanceEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
