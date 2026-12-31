import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import { verifyFiniteFockNormalCumulants } from './finite-fock-normal-cumulants-replay.js';
import type {
  FinitePassiveFockCumulantObstructionRequest,
  certifyFinitePassiveFockCumulantObstruction,
} from './finite-passive-fock-cumulant-obstruction.js';
export type FinitePassiveFockCumulantObstructionReport = ReturnType<
  typeof certifyFinitePassiveFockCumulantObstruction
>;
/** Independently multiply transformed local normalized moment functions
 * first, then recover cumulants by derivative recurrence. This does not
 * reuse the producer's additive cumulant and exponential construction. */
export function verifyFinitePassiveFockCumulantObstruction(
  input: FinitePassiveFockCumulantObstructionRequest,
  claimed: FinitePassiveFockCumulantObstructionReport,
  maxIndependentNetworkWork: number,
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
    const n = r.bits.length,
      m = r.modeUnitary.length,
      N = 2 ** n,
      R = r.maximumOrder,
      K = ((R + 1) * (R + 2)) / 2,
      safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
    const sources = [
      ...r.bits.flatMap((b) => [...b.zero, ...b.one]),
      ...r.auxiliary,
      r.targetZero,
      r.targetOne,
    ];
    if (
      !safe(n, 1, 6) ||
      !safe(m, 1, 16) ||
      !safe(R, 1, 6) ||
      !safe(r.signalOutputMode, 0, m - 1) ||
      !safe(r.maximumTotalPhotonCutoff, 1, 256) ||
      !safe(r.maximumSourceWork, 1, 100000000) ||
      !safe(r.maximumIndependentWorkPerSource, 1, 10000000) ||
      !safe(r.maximumAggregateIndependentSourceWork, 1, 1000000000) ||
      !safe(r.maximumNetworkWork, 1, 10000000) ||
      !safe(maxIndependentNetworkWork, 1, 10000000) ||
      r.modeUnitary.some((row) => row.length !== m) ||
      r.bits.some((b) => b.zero.length < 1 || b.zero.length !== b.one.length) ||
      r.bits.reduce((s, b) => s + b.zero.length, r.auxiliary.length) !== m ||
      r.targetTruthTable.length !== N ||
      r.targetTruthTable.some((x) => !Object.is(x, 0) && !Object.is(x, 1)) ||
      sources.some(
        (x) =>
          x.maximumOrder !== R ||
          x.maxRationalBits !== r.maxRationalBits ||
          !safe(x.maxWork, 1, 10000000),
      ) ||
      sources.reduce((s, x) => s + x.maxWork, 0) > r.maximumSourceWork ||
      sources.length * r.maximumIndependentWorkPerSource >
        r.maximumAggregateIndependentSourceWork ||
      c.sourceProofs.length !== sources.length
    )
      return mismatch('Original finite passive Fock manifest or source caps differ');
    const work = m * m * m + N * (m * K * (R + 2) + R * K * K + n * n * K * 4),
      independentWork = m * m * m + N * (m * K * K + K * K * 2 + n * n * K * 4) + R * K * K;
    if (c.networkWork !== work || work > r.maximumNetworkWork)
      return mismatch('Original passive network work differs');
    if (independentWork > maxIndependentNetworkWork)
      return {
        status: 'independent-passive-Fock-network-work-withheld' as const,
        certificate: null,
      };
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      keys = Array.from({ length: R + 1 }, (_, d) =>
        Array.from({ length: d + 1 }, (_, p) => [p, d - p] as const),
      ).flat(),
      key = (p: number, q: number) => p + ':' + q;
    const factorials = [1n];
    for (let i = 1; i <= R; i++) factorials.push(factorials[i - 1]! * BigInt(i));
    const fact = (n: number) => factorials[n]!,
      choose = (n: number, k: number) => fact(n) / (fact(k) * fact(n - k)),
      sub = (x: GaussianRational, y: GaussianRational) => a.cadd(x, a.cscale(y, -1n)),
      max = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n >= 0n ? x : y),
      abs = (x: SignedRational) => (x.n < 0n ? a.neg(x) : x),
      componentAbs = (x: GaussianRational) => max(abs(x.re), abs(x.im));
    const values = sources.map((source, i) => {
      const e = c.sourceProofs[i]!,
        replay = verifyFiniteFockNormalCumulants(
          source,
          e.proof,
          r.maximumIndependentWorkPerSource,
        );
      if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(e.replay))
        throw new Error('Original local Fock source replay differs');
      const table = replay.certificate.table;
      return {
        support: replay.certificate.verifiedPhotonSupport,
        moments: new Map(
          table.map((x) => [key(x.creationOrder, x.annihilationOrder), a.pc(x.moment)]),
        ),
        cumulants: new Map(
          table.map((x) => [key(x.creationOrder, x.annihilationOrder), a.pc(x.cumulant)]),
        ),
      };
    });
    let cursor = 0;
    const bits = r.bits.map((b) => ({
        zero: values.slice(cursor, (cursor += b.zero.length)),
        one: values.slice(cursor, (cursor += b.one.length)),
      })),
      aux = values.slice(cursor, (cursor += r.auxiliary.length)),
      target = values.slice(cursor);
    const preparations = Array.from({ length: N }, (_, w) => [
      ...bits.flatMap((b, i) => (w & (1 << i) ? b.one : b.zero)),
      ...aux,
    ]);
    const cutoff = Math.max(
      1,
      ...target.map((x) => x.support),
      ...preparations.map((row) => row.reduce((s, x) => s + x.support, 0)),
    );
    if (cutoff > r.maximumTotalPhotonCutoff || c.verifiedTotalPhotonCutoff !== cutoff)
      return mismatch('Original combined photon support differs');
    const S = r.modeUnitary.map((row) => row.map(a.pc));
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        let z = a.zero;
        for (let k = 0; k < m; k++) z = a.cadd(z, a.cmul(a.conj(S[k]![i]!), S[k]![j]!));
        if (z.im.n !== 0n || a.sub(z.re, i === j ? one : zero).n !== 0n)
          return mismatch('Original passive unitary column proof differs');
      }
    const amp = S[r.signalOutputMode]!,
      pow = (x: GaussianRational, k: number) => {
        let z = a.one;
        for (let i = 0; i < k; i++) z = a.cmul(z, x);
        return z;
      };
    // Count ordered bidegree compositions by multiplying the coefficient
    // enumerator rather than recursion on individual cumulant coordinates.
    let counts = new Map<string, bigint>([[key(0, 0), 1n]]);
    const totals = new Map<string, bigint>();
    for (let k = 1; k <= R; k++) {
      const next = new Map<string, bigint>();
      for (const [p, q] of keys) {
        let sum = 0n;
        for (const [i, j] of keys)
          if (i + j > 0 && i <= p && j <= q) sum += counts.get(key(p - i, q - j)) ?? 0n;
        next.set(key(p, q), sum);
        totals.set(key(p, q), (totals.get(key(p, q)) ?? 0n) + sum);
      }
      counts = next;
    }
    const b = BigInt(cutoff + R),
      constants = keys.map(([p, q]) =>
        p + q === 0 ? 1n : 2n * fact(p) * fact(q) * b ** BigInt(p + q) * totals.get(key(p, q))!,
      );
    const allCumulants: Array<Map<string, GaussianRational>> = [],
      rows = [];
    let average = zero,
      worst = zero,
      worstFace = zero;
    for (const [word, states] of preparations.entries()) {
      let product = new Map<string, GaussianRational>([[key(0, 0), a.one]]);
      for (const [i, state] of states.entries()) {
        const local = new Map(
          keys.map(([p, q]) => [
            key(p, q),
            a.cscale(
              a.cmul(
                state.moments.get(key(p, q))!,
                a.cmul(pow(a.conj(amp[i]!), p), pow(amp[i]!, q)),
              ),
              1n,
              fact(p) * fact(q),
            ),
          ]),
        );
        const next = new Map<string, GaussianRational>();
        for (const [p, q] of keys) {
          let sum = a.zero;
          for (const [j, k] of keys)
            if (j <= p && k <= q) {
              const x = product.get(key(p - j, q - k)),
                y = local.get(key(j, k));
              if (x && y) sum = a.cadd(sum, a.cmul(x, y));
            }
          next.set(key(p, q), sum);
        }
        product = next;
      }
      const moments = new Map(
          keys.map(([p, q]) => [key(p, q), a.cscale(product.get(key(p, q))!, fact(p) * fact(q))]),
        ),
        cum = new Map<string, GaussianRational>([[key(0, 0), a.zero]]);
      for (const [p, q] of keys) {
        if (p + q === 0) continue;
        let v = moments.get(key(p, q))!;
        if (p > 0) {
          for (let i = 0; i < p; i++)
            for (let j = 0; j <= q; j++)
              if (i !== p - 1 || j !== q)
                v = a.cadd(
                  v,
                  a.cscale(
                    a.cmul(cum.get(key(i + 1, j))!, moments.get(key(p - 1 - i, q - j))!),
                    -choose(p - 1, i) * choose(q, j),
                  ),
                );
        } else
          for (let j = 0; j < q - 1; j++)
            v = a.cadd(
              v,
              a.cscale(
                a.cmul(cum.get(key(0, j + 1))!, moments.get(key(0, q - j - 1))!),
                -choose(q - 1, j),
              ),
            );
        cum.set(key(p, q), v);
      }
      allCumulants.push(cum);
      const t = target[r.targetTruthTable[word]!]!;
      let lower = zero;
      const table = keys.map(([p, q], i) => {
        const id = key(p, q),
          v = moments.get(id)!,
          z = cum.get(id)!;
        if (p + q > 0) {
          lower = max(
            lower,
            a.scale(componentAbs(sub(v, t.moments.get(id)!)), 1n, 2n * b ** BigInt(p + q)),
          );
          lower = max(lower, a.scale(componentAbs(sub(z, t.cumulants.get(id)!)), 1n, constants[i]));
        }
        return {
          creationOrder: p,
          annihilationOrder: q,
          moment: a.serialize(v),
          cumulant: a.serialize(z),
        };
      });
      average = a.add(average, lower);
      worst = max(worst, lower);
      rows.push({ word, table, traceDistanceLowerBound: serializeSignedRational(lower) });
    }
    const faces = [];
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        for (let word = 0; word < N; word++) {
          if (word & ((1 << i) | (1 << j))) continue;
          const corners = [word, word | (1 << i), word | (1 << j), word | (1 << i) | (1 << j)],
            signs = [1n, -1n, -1n, 1n];
          let lower = zero;
          for (const [ix, [p, q]] of keys.entries())
            if (p + q > 0) {
              const id = key(p, q),
                delta = corners.reduce(
                  (sum, w, k) => a.cadd(sum, a.cscale(allCumulants[w]!.get(id)!, signs[k]!)),
                  a.zero,
                );
              if (delta.re.n !== 0n || delta.im.n !== 0n)
                return mismatch('Original independent product cumulant additivity differs');
              const ideal = corners.reduce(
                (sum, w, k) =>
                  a.cadd(
                    sum,
                    a.cscale(target[r.targetTruthTable[w]!]!.cumulants.get(id)!, signs[k]!),
                  ),
                a.zero,
              );
              lower = max(lower, a.scale(componentAbs(ideal), 1n, 4n * constants[ix]!));
            }
          worstFace = max(worstFace, lower);
          faces.push({
            firstBit: i,
            secondBit: j,
            baseWord: word,
            meanTraceDistanceLowerBound: serializeSignedRational(lower),
          });
        }
    const constTable = keys.map(([p, q], i) => ({
        creationOrder: p,
        annihilationOrder: q,
        constant: String(constants[i]!),
      })),
      mean = serializeSignedRational(a.scale(average, 1n, BigInt(N))),
      maxInput = serializeSignedRational(worst),
      face = serializeSignedRational(worstFace);
    if (
      !Object.is(p.status, 'certified-finite-passive-Fock-normal-cumulant-obstruction') ||
      !Object.is(
        p.scope,
        'finite-product-Fock-mixture-passive-normal-cumulant-trace-distance-obstruction',
      ) ||
      JSON.stringify([
        c.cumulantContinuityConstants,
        c.rows,
        c.faces,
        c.meanTraceDistanceLowerBound,
        c.worstInputTraceDistanceLowerBound,
        c.networkIndependentWorstFaceMeanTraceDistanceLowerBound,
        c.hardwareExecuted,
        c.postselectionUsed,
      ]) !== JSON.stringify([constTable, rows, faces, mean, maxInput, face, false, false])
    )
      return mismatch(
        'Original passive Fock moments, continuity constants or trace lower bound differs',
      );
    return {
      status: 'verified-finite-passive-Fock-normal-cumulant-obstruction' as const,
      certificate: {
        verifiedTotalPhotonCutoff: cutoff,
        meanTraceDistanceLowerBound: mean,
        worstInputTraceDistanceLowerBound: maxInput,
        networkIndependentWorstFaceMeanTraceDistanceLowerBound: face,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
