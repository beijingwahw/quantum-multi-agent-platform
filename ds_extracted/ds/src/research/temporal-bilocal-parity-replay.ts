import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  verifyTemporalMemoryRank,
  type TemporalMemoryRankReport,
} from './temporal-memory-rank-replay.js';
import type {
  TemporalMemoryRankRequest,
  auditTemporalBilocalParity,
} from './temporal-memory-rank.js';
export type TemporalBilocalParityReport = ReturnType<typeof auditTemporalBilocalParity>;
export interface TemporalBilocalParityReplayRequest {
  readonly table: TemporalMemoryRankRequest;
  readonly rankProof: TemporalMemoryRankReport;
}
/** Independently derive all four setting-weighted bilocal parity means,
 * exact outward confidence and bias bounds, and the conditional
 * two-memory threshold. Device assumption verification remains separate. */
export function verifyTemporalBilocalParity(
  input: TemporalBilocalParityReplayRequest,
  claimed: TemporalBilocalParityReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.table,
    A = boundedComplexRational(4096),
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (m.links !== 2 || m.centralOutcomes !== 4)
    throw new RangeError('Bilocal parity requires two links and two bits');
  const rank = verifyTemporalMemoryRank(m, r.rankProof);
  if (!rank.certificate) return mismatch('independent temporal table evidence withheld');
  const statistical = m.mode === 'independent-shot-counts',
    zero = A.f(0n),
    one = A.f(1n),
    abs = (x: SignedRational) => (x.n < 0n ? A.neg(x) : x),
    sqrts = (v: SignedRational) => {
      const S = 1n << 24n,
        z = v.n * S * S;
      let lo = 0n,
        hi = 1n;
      while (hi * hi * v.d <= z) hi *= 2n;
      while (hi - lo > 1n) {
        const mid = (lo + hi) / 2n;
        if (mid * mid * v.d <= z) lo = mid;
        else hi = mid;
      }
      return { lower: A.f(lo, S), upper: A.f(lo * lo * v.d === z ? lo : lo + 1n, S) };
    },
    f = (v: { numerator: number; denominator: number }) =>
      A.f(BigInt(v.numerator), BigInt(v.denominator)),
    average = (xs: readonly SignedRational[]) =>
      A.scale(xs.reduce(A.add, zero), 1n, BigInt(xs.length));
  try {
    const totals = m.weights.map((row) => row.reduce((a, b) => a + BigInt(b), 0n)),
      mean = (x: number, sign: (a1: number, a2: number, b0: number, b1: number) => number) => {
        let val = 0n;
        for (let a1 = 0; a1 < 2; a1++)
          for (let a2 = 0; a2 < 2; a2++)
            for (let b0 = 0; b0 < 2; b0++)
              for (let b1 = 0; b1 < 2; b1++) {
                const column = (a1 + 2 * a2) * 4 + b0 + 2 * b1;
                val += BigInt(m.weights[x]![column]!) * BigInt(sign(a1, a2, b0, b1));
              }
        return A.f(val, totals[x]);
      },
      sign = (b: number) => (b === 0 ? 1 : -1);
    let k = 0n;
    if (statistical) {
      const gamma = f(m.failureProbability!);
      let power = 1n;
      while (gamma.n * power < 32n * gamma.d) {
        power *= 2n;
        k++;
      }
    }
    const delta = totals.map((N) => sqrts(A.f(14n * k, 10n * N)).upper),
      cells = Array.from({ length: 4 }, (_, x) => [
        mean(x, (a1) => sign(a1)),
        mean(x, (_a1, a2) => sign(a2)),
        mean(x, (a1, a2, b0) => sign(a1 ^ a2 ^ b0)),
        mean(x, (a1, a2, _b0, b1) => sign(a1 ^ a2 ^ b1)),
      ]),
      I = average(cells.map((row) => row[2]!)),
      J = average(cells.map((row, x) => A.scale(row[3]!, x === 1 || x === 2 ? -1n : 1n))),
      d = average(delta),
      nonnegative = (x: SignedRational) => (x.n < 0n ? zero : x),
      lower = A.add(
        sqrts(nonnegative(A.sub(abs(I), d))).lower,
        sqrts(nonnegative(A.sub(abs(J), d))).lower,
      );
    const bias = [0, 1].map((i) => {
      const bounds = [0, 1].map((a) => {
        const xs = [0, 1, 2, 3].filter((x) => ((x >> i) & 1) === a),
          v = A.add(abs(average(xs.map((x) => cells[x]![i]!))), average(xs.map((x) => delta[x]!)));
        return cmp(v, one) > 0n ? one : v;
      });
      return cmp(bounds[0]!, bounds[1]!) >= 0n ? bounds[0]! : bounds[1]!;
    });
    let classical = sqrts(A.mul(A.add(one, bias[0]!), A.add(one, bias[1]!))).upper;
    if (m.bilocalImperfections) {
      const q = f(m.bilocalImperfections.drift),
        leak = f(m.bilocalImperfections.leakage),
        maxBias = cmp(bias[0]!, bias[1]!) >= 0n ? bias[0]! : bias[1]!;
      classical = A.add(
        A.add(one, maxBias),
        A.add(A.scale(q, 2n), A.scale(sqrts(A.scale(A.add(leak, q), 2n)).upper, 2n)),
      );
    }
    const sufficient = r.rankProof.assumptionsSufficient,
      both = sufficient && cmp(lower, classical) > 0n;
    if (
      !Object.is(
        p.scope,
        'conditional-bilocal-parity-memory-witness-not-proof-of-device-assumptions',
      ) ||
      JSON.stringify([
        p.assumptionsSufficient,
        p.I,
        p.J,
        p.starWitnessLower,
        p.classicalBitBoundUpper,
        p.biasUpperByLink,
        p.conditionallyCertifiesBothMemories,
      ]) !==
        JSON.stringify([
          sufficient,
          serializeSignedRational(I),
          serializeSignedRational(J),
          serializeSignedRational(lower),
          serializeSignedRational(classical),
          bias.map(serializeSignedRational),
          both,
        ])
    )
      return mismatch('bilocal parity, bias, confidence or threshold differs');
    return {
      status: 'verified-temporal-bilocal-parity' as const,
      certificate: {
        conditionallyCertifiesBothMemories: both,
        starWitnessLower: serializeSignedRational(lower),
        classicalBitBoundUpper: serializeSignedRational(classical),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'temporal-bilocal-parity-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
