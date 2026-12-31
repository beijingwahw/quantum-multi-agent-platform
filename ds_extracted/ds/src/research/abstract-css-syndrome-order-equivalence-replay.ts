import { createHash } from 'node:crypto';
import type {
  AbstractCssSyndromeOrderEquivalenceRequest,
  certifyAbstractCssSyndromeOrderEquivalence,
} from './abstract-css-syndrome-order-equivalence.js';
export type AbstractCssSyndromeOrderEquivalenceReport = ReturnType<
  typeof certifyAbstractCssSyndromeOrderEquivalence
>;
/** Independently derive the actual binary block map from crossing
 * parities, rather than simulating all basis columns through CNOTs. */
export function verifyAbstractCssSyndromeOrderEquivalence(
  input: AbstractCssSyndromeOrderEquivalenceRequest,
  claimed: AbstractCssSyndromeOrderEquivalenceReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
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
      !safe(maxIndependentWork, 1, 10000000) ||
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
      return mismatch('Original complete abstract CSS interaction population invalid');
    const all = [...r.dataIds, ...r.checks.map((x) => x.id)],
      n = r.dataIds.length,
      N = all.length,
      x = r.checks.filter((x) => x.basis === 'X'),
      z = r.checks.filter((x) => x.basis === 'Z'),
      work =
        N * (r.gateOrder.length * 2 + r.checks.length * n + n) +
        x.length * z.length * (n * n + 2 * n + 2),
      independentWork =
        x.length * z.length * n * (r.gateOrder.length * 2 + 2 * n + 2) +
        N * N * (x.length * z.length + 2 * n + 2) +
        r.checks.length * n * n;
    if (
      p.requiredWork !== work ||
      !Object.is(
        p.scope,
        'exact-abstract-CNOT-CSS-syndrome-order-canonical-permutation-equivalence',
      )
    )
      return mismatch('Original abstract CSS order work or scope differs');
    if (work > r.maximumWork) {
      if (p.status !== 'abstract-CSS-order-work-withheld' || !Object.is(p.certificate, null))
        return mismatch('Original CSS order work refusal differs');
      return {
        status: 'verified-original-abstract-CSS-order-work-withheld' as const,
        certificate: null,
      };
    }
    if (independentWork > maxIndependentWork)
      return { status: 'independent-abstract-CSS-order-work-withheld' as const, certificate: null };
    if (
      p.status !== 'certified-abstract-CSS-syndrome-order-equivalence' ||
      Object.is(p.certificate, null)
    )
      return mismatch('Original abstract CSS equivalence evidence withheld');
    const crossing = x.flatMap((a) =>
      z.map((b) => {
        const common = r.dataIds.filter((d) => a.dataIds.includes(d) && b.dataIds.includes(d)),
          xBefore = common.filter(
            (d) =>
              r.gateOrder.findIndex((g) => g.checkId === a.id && g.dataId === d) <
              r.gateOrder.findIndex((g) => g.checkId === b.id && g.dataId === d),
          );
        return {
          xCheck: a.id,
          zCheck: b.id,
          sharedDataCount: common.length,
          xBeforeZCount: xBefore.length,
          unwantedAncillaCouplingParity: xBefore.length % 2,
        };
      }),
    );
    const cssCommutes = crossing.every((q) => q.sharedDataCount % 2 === 0);
    const rank = (rows: typeof x) => {
      const matrix = rows.map((row) =>
        r.dataIds.map<number>((id) => (row.dataIds.includes(id) ? 1 : 0)),
      );
      let rank = 0;
      for (let j = 0; j < n; j++) {
        const i = matrix.findIndex((v, k) => k >= rank && v[j] === 1);
        if (i < 0) continue;
        [matrix[i], matrix[rank]] = [matrix[rank]!, matrix[i]!];
        for (let k = rank + 1; k < matrix.length; k++)
          if (matrix[k]![j] === 1) matrix[k] = matrix[k]!.map((v, l) => v ^ matrix[rank]![l]!);
        rank++;
      }
      return rank;
    };
    const rankX = rank(x),
      rankZ = rank(z);
    const columns = all.map((id) => {
      const expected = all.map((q) => {
        if (q === id) return 1;
        if (
          dataSet.has(q) &&
          checkMap.get(id)?.basis === 'X' &&
          checkMap.get(id)!.dataIds.includes(q)
        )
          return 1;
        if (
          dataSet.has(id) &&
          checkMap.get(q)?.basis === 'Z' &&
          checkMap.get(q)!.dataIds.includes(id)
        )
          return 1;
        return 0;
      });
      const actual = expected.map(
        (v, i) =>
          v ^
          (crossing.find((row) => row.xCheck === id && row.zCheck === all[i])
            ?.unwantedAncillaCouplingParity ?? 0),
      );
      return {
        inputId: id,
        actualOutput: actual.join(''),
        canonicalOutput: expected.join(''),
        matches: actual.every((v, i) => v === expected[i]),
      };
    });
    const equivalent = cssCommutes && columns.every((x) => x.matches),
      digest = createHash('sha256')
        .update(JSON.stringify([r, all, columns, crossing, cssCommutes, rankX, rankZ]))
        .digest('hex'),
      c = p.certificate;
    if (
      JSON.stringify([
        c.qubitOrder,
        c.columns,
        c.crossing,
        c.cssChecksCommute,
        c.rankX,
        c.rankZ,
        c.logicalQubitsIfCss,
        c.idealAbstractCnotPermutationEquivalent,
        c.artifactDigest,
        c.physicalPulseScheduleEstablished,
        c.circuitDistanceEstablished,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        all,
        columns,
        crossing,
        cssCommutes,
        rankX,
        rankZ,
        cssCommutes ? n - rankX - rankZ : null,
        equivalent,
        digest,
        false,
        false,
        false,
      ])
    )
      return mismatch('Original exact crossing-block CSS CNOT permutation or rank differs');
    return {
      status: 'verified-abstract-CSS-syndrome-order-equivalence' as const,
      certificate: {
        idealAbstractCnotPermutationEquivalent: equivalent,
        cssChecksCommute: cssCommutes,
        artifactDigest: digest,
        circuitDistanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
