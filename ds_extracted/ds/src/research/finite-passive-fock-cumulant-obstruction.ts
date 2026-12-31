import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
  type SignedRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import {
  certifyFiniteFockNormalCumulants,
  type FiniteFockNormalCumulantsRequest,
} from './finite-fock-normal-cumulants.js';
import { verifyFiniteFockNormalCumulants } from './finite-fock-normal-cumulants-replay.js';
export interface FinitePassiveFockCumulantObstructionRequest {
  readonly bits: ReadonlyArray<{
    readonly zero: readonly FiniteFockNormalCumulantsRequest[];
    readonly one: readonly FiniteFockNormalCumulantsRequest[];
  }>;
  readonly auxiliary: readonly FiniteFockNormalCumulantsRequest[];
  readonly modeUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly signalOutputMode: number;
  readonly targetZero: FiniteFockNormalCumulantsRequest;
  readonly targetOne: FiniteFockNormalCumulantsRequest;
  readonly targetTruthTable: ReadonlyArray<0 | 1>;
  readonly maximumOrder: number;
  readonly maximumTotalPhotonCutoff: number;
  readonly maxRationalBits: number;
  readonly maximumSourceWork: number;
  readonly maximumIndependentWorkPerSource: number;
  readonly maximumAggregateIndependentSourceWork: number;
  readonly maximumNetworkWork: number;
}
const factorial = (n: number) => {
  let f = 1n;
  for (let k = 2; k <= n; k++) f *= BigInt(k);
  return f;
};
/** Exact finite single-mode product Fock mixtures through a passive
 * optical unitary; normal cumulants transform additively, even when
 * coherent lower moments interfere. Transfer bounded moment and face
 * discrepancies to conditional reduced-state trace-distance lower bounds. */
export function certifyFinitePassiveFockCumulantObstruction(
  input: FinitePassiveFockCumulantObstructionRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-product-Fock-mixture-passive-normal-cumulant-trace-distance-obstruction' as const;
  const n = r.bits.length,
    m = r.modeUnitary.length,
    N = 2 ** n,
    R = r.maximumOrder,
    K = ((R + 1) * (R + 2)) / 2,
    safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  const sourceRequests = [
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
    r.modeUnitary.some((row) => row.length !== m) ||
    r.bits.some((b) => b.zero.length < 1 || b.zero.length !== b.one.length) ||
    r.bits.reduce((s, b) => s + b.zero.length, r.auxiliary.length) !== m ||
    r.targetTruthTable.length !== N ||
    r.targetTruthTable.some((x) => !Object.is(x, 0) && !Object.is(x, 1)) ||
    sourceRequests.some(
      (x) =>
        x.maximumOrder !== R ||
        x.maxRationalBits !== r.maxRationalBits ||
        !safe(x.maxWork, 1, 10000000),
    ) ||
    sourceRequests.reduce((s, x) => s + x.maxWork, 0) > r.maximumSourceWork ||
    sourceRequests.length * r.maximumIndependentWorkPerSource >
      r.maximumAggregateIndependentSourceWork
  )
    throw new RangeError('Invalid original finite passive cumulant network or source caps');
  const networkWork = m * m * m + N * (m * K * (R + 2) + R * K * K + n * n * K * 4);
  if (networkWork > r.maximumNetworkWork)
    return {
      status: 'finite-passive-Fock-network-work-withheld' as const,
      scope,
      certificate: null,
    };
  const sourceProofs = [];
  for (const source of sourceRequests) {
    const proof = certifyFiniteFockNormalCumulants(source),
      replay = verifyFiniteFockNormalCumulants(source, proof, r.maximumIndependentWorkPerSource);
    if (!replay.certificate)
      return {
        status: 'finite-passive-Fock-source-proof-withheld' as const,
        scope,
        certificate: null,
      };
    sourceProofs.push({ proof, replay });
  }
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    keys = Array.from({ length: R + 1 }, (_, d) =>
      Array.from({ length: d + 1 }, (_, p) => [p, d - p] as const),
    ).flat(),
    key = (p: number, q: number) => p + ':' + q;
  const values = sourceProofs.map((x) => {
    const c = x.replay.certificate;
    if (Object.is(c, null)) throw new Error('Missing source cumulant evidence');
    return {
      support: c.verifiedPhotonSupport,
      moments: new Map(
        c.table.map((v) => [key(v.creationOrder, v.annihilationOrder), a.pc(v.moment)]),
      ),
      cumulants: new Map(
        c.table.map((v) => [key(v.creationOrder, v.annihilationOrder), a.pc(v.cumulant)]),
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
  const support = (v: ReadonlyArray<(typeof values)[number]>) =>
      v.reduce((s, x) => s + x.support, 0),
    cutoff = Math.max(
      1,
      target[0]!.support,
      target[1]!.support,
      support(aux) + bits.reduce((s, b) => s + Math.max(support(b.zero), support(b.one)), 0),
    );
  if (cutoff > r.maximumTotalPhotonCutoff)
    return { status: 'finite-passive-Fock-cutoff-withheld' as const, scope, certificate: null };
  const S = r.modeUnitary.map((row) => row.map(a.pc));
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      const z = a.dot(S[i]!, S[j]!);
      if (z.im.n !== 0n || a.sub(z.re, i === j ? one : zero).n !== 0n)
        return {
          status: 'finite-passive-Fock-unitarity-withheld' as const,
          scope,
          certificate: null,
        };
    }
  const pow = (x: GaussianRational, k: number) => {
    let z = a.one;
    for (let i = 0; i < k; i++) z = a.cmul(z, x);
    return z;
  };
  const amps = S[r.signalOutputMode]!,
    factors = keys.map(([p, q]) => amps.map((x) => a.cmul(pow(a.conj(x), p), pow(x, q))));
  const abs = (x: SignedRational) => (x.n < 0n ? a.neg(x) : x),
    max = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n >= 0n ? x : y),
    componentAbs = (v: GaussianRational) => max(abs(v.re), abs(v.im)),
    sub = (x: GaussianRational, y: GaussianRational) => a.cadd(x, a.cscale(y, -1n));
  const base = BigInt(cutoff + R),
    compositionCounts = new Map<string, bigint>();
  const count = (p: number, q: number, k: number): bigint => {
    if (k === 0) return p === 0 && q === 0 ? 1n : 0n;
    const id = key(p, q) + ':' + k,
      old = compositionCounts.get(id);
    if (old !== undefined) return old;
    let sum = 0n;
    for (let i = 0; i <= p; i++)
      for (let j = 0; j <= q; j++) if (i + j > 0) sum += count(p - i, q - j, k - 1);
    compositionCounts.set(id, sum);
    return sum;
  };
  const cumulantConstants = keys.map(([p, q]) => {
    const degree = p + q;
    if (degree === 0) return 1n;
    let terms = 0n;
    for (let k = 1; k <= degree; k++) terms += count(p, q, k);
    return 2n * factorial(p) * factorial(q) * base ** BigInt(degree) * terms;
  });
  const rows = [],
    actualCumulants: Array<Map<string, GaussianRational>> = [];
  let meanBound = zero,
    worstBound = zero,
    faceWorst = zero;
  for (let word = 0; word < N; word++) {
    const states = [...bits.flatMap((b, i) => (word & (1 << i) ? b.one : b.zero)), ...aux],
      cumulants = new Map<string, GaussianRational>();
    for (const [ix, [p, q]] of keys.entries()) {
      const v = states.reduce(
        (sum, s, i) => a.cadd(sum, a.cmul(factors[ix]![i]!, s.cumulants.get(key(p, q))!)),
        a.zero,
      );
      cumulants.set(key(p, q), v);
    }
    actualCumulants.push(cumulants);
    const normalized = new Map(
      keys
        .filter(([p, q]) => p + q > 0)
        .map(([p, q]) => [
          key(p, q),
          a.cscale(cumulants.get(key(p, q))!, 1n, factorial(p) * factorial(q)),
        ]),
    );
    let power = normalized;
    const exp = new Map(keys.map(([p, q]) => [key(p, q), p + q === 0 ? a.one : a.zero]));
    for (let k = 1; k <= R; k++) {
      for (const [id, v] of power) exp.set(id, a.cadd(exp.get(id)!, a.cscale(v, 1n, factorial(k))));
      if (k === R) break;
      const next = new Map<string, GaussianRational>();
      for (const [p, q] of keys)
        if (p + q >= k + 1) {
          let v = a.zero;
          for (const [i, j] of keys)
            if (i + j > 0 && i <= p && j <= q) {
              const x = power.get(key(p - i, q - j)),
                y = normalized.get(key(i, j));
              if (x && y) v = a.cadd(v, a.cmul(x, y));
            }
          next.set(key(p, q), v);
        }
      power = next;
    }
    const t = target[r.targetTruthTable[word]!]!;
    let bound = zero;
    const table = keys.map(([p, q], ix) => {
      const id = key(p, q),
        moment = a.cscale(exp.get(id)!, factorial(p) * factorial(q)),
        cum = cumulants.get(id)!;
      if (p + q > 0) {
        bound = max(
          bound,
          a.scale(componentAbs(sub(moment, t.moments.get(id)!)), 1n, 2n * base ** BigInt(p + q)),
        );
        bound = max(
          bound,
          a.scale(componentAbs(sub(cum, t.cumulants.get(id)!)), 1n, cumulantConstants[ix]),
        );
      }
      return {
        creationOrder: p,
        annihilationOrder: q,
        moment: a.serialize(moment),
        cumulant: a.serialize(cum),
      };
    });
    meanBound = a.add(meanBound, bound);
    worstBound = max(worstBound, bound);
    rows.push({ word, table, traceDistanceLowerBound: serializeSignedRational(bound) });
  }
  const faces = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let word = 0; word < N; word++) {
        if (word & ((1 << i) | (1 << j))) continue;
        const words = [word, word | (1 << i), word | (1 << j), word | (1 << i) | (1 << j)],
          signs = [1n, -1n, -1n, 1n];
        let lower = zero;
        for (const [ix, [p, q]] of keys.entries()) {
          if (p + q === 0) continue;
          const id = key(p, q),
            actual = words.reduce(
              (sum, w, k) => a.cadd(sum, a.cscale(actualCumulants[w]!.get(id)!, signs[k]!)),
              a.zero,
            );
          if (actual.re.n !== 0n || actual.im.n !== 0n)
            throw new Error('Original passive normal cumulant not additively separable');
          const delta = words.reduce(
            (sum, w, k) =>
              a.cadd(sum, a.cscale(target[r.targetTruthTable[w]!]!.cumulants.get(id)!, signs[k]!)),
            a.zero,
          );
          lower = max(lower, a.scale(componentAbs(delta), 1n, 4n * cumulantConstants[ix]!));
        }
        faceWorst = max(faceWorst, lower);
        faces.push({
          firstBit: i,
          secondBit: j,
          baseWord: word,
          meanTraceDistanceLowerBound: serializeSignedRational(lower),
        });
      }
  return {
    status: 'certified-finite-passive-Fock-normal-cumulant-obstruction' as const,
    scope,
    certificate: {
      sourceProofs,
      verifiedTotalPhotonCutoff: cutoff,
      networkWork,
      cumulantContinuityConstants: keys.map(([p, q], i) => ({
        creationOrder: p,
        annihilationOrder: q,
        constant: String(cumulantConstants[i]!),
      })),
      rows,
      faces,
      meanTraceDistanceLowerBound: serializeSignedRational(a.scale(meanBound, 1n, BigInt(N))),
      worstInputTraceDistanceLowerBound: serializeSignedRational(worstBound),
      networkIndependentWorstFaceMeanTraceDistanceLowerBound: serializeSignedRational(faceWorst),
      hardwareExecuted: false as const,
      postselectionUsed: false as const,
    },
  };
}
