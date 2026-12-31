import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  DistributedReadoutExactMultibudgetRequest,
  optimizeDistributedReadoutExactMultibudget,
} from './distributed-readout-exact-multibudget.js';
export type DistributedReadoutExactMultibudgetReport = ReturnType<
  typeof optimizeDistributedReadoutExactMultibudget
>;
interface Value {
  score: SignedRational;
  qubits: number;
  reply: number;
  calls: number;
  ticks: number;
}
/** Independently evaluate the finite remaining-resource recurrence and
 * verify the selected batches and exact rational variance certificate. */
export function verifyDistributedReadoutExactMultibudget(
  input: DistributedReadoutExactMultibudgetRequest,
  claimed: DistributedReadoutExactMultibudgetReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.qubitsPerRegister, 1, 64) ||
    !safe(r.pairs, 1, 128) ||
    !safe(r.coherentPairLimit, 1, r.pairs) ||
    !safe(r.maximumTransmittedQubits, 0, 32768) ||
    !safe(r.maximumClassicalReplyBits, 0, 32768) ||
    !safe(r.maximumTotalControlledCalls, 0, 8192) ||
    !safe(r.maximumClockQueriesPerBatch, 1, 64) ||
    !safe(r.maximumStates, 1, 1000000) ||
    !safe(r.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid readout multibudget replay caps');
  const timing = r.serialTiming;
  const weighting = r.weighting ?? 'pair-count';
  if (!['pair-count', 'inverse-variance-upper'].includes(weighting))
    throw new RangeError('Invalid estimator replay weighting');
  if (
    timing &&
    (!safe(timing.directQubitTicks, 1, 1000000) ||
      !safe(timing.controlledCallTicks, 1, 1000000) ||
      !safe(timing.classicalReplyBitTicks, 0, 1000000) ||
      !safe(timing.maximumDeadlineTicks, 1, Number.MAX_SAFE_INTEGER))
  )
    throw new RangeError('Invalid readout declared serial replay timing');
  const deadline = timing?.maximumDeadlineTicks ?? 0;
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    eps = f(r.epsilon),
    alpha = f(r.failureTarget),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (eps.n <= 0n || eps.n > eps.d || alpha.n <= 0n || alpha.n > alpha.d)
    throw new RangeError('Invalid readout replay probability target');
  const n = r.qubitsPerRegister,
    N = r.pairs;
  const objective = (t: number, score: SignedRational) =>
    weighting === 'pair-count' ? score : A.f(-BigInt(t * t) * score.d, score.n);
  try {
    const options = Array.from({ length: r.coherentPairLimit }, (_, i) => i + 1).flatMap((t) => {
      const h = 1 + Math.ceil(Math.log2(t)),
        result = [
          {
            t,
            q: 0,
            h: 0,
            cost: t * n,
            reply: 0,
            ticks: timing ? t * n * timing.directQubitTicks : 0,
            score: A.f(BigInt(t)),
          },
        ];
      for (let q = 1; t > 1 && q <= r.maximumClockQueriesPerBatch; q++) {
        const cost = q * (2 * n + h);
        if (!timing && cost >= t * n) break;
        const ticks = timing
          ? q * timing.controlledCallTicks + cost * timing.classicalReplyBitTicks
          : 0;
        // Equivalent rational bound formed by squaring the upper-bound angle
        // divided by 1 - angle²/2, rather than using the expanded expression.
        const angle = A.f(355n, 226n * BigInt(q + 1)),
          x2 = A.mul(angle, angle),
          d = A.sub(one, A.scale(x2, 1n, 2n)),
          d2 = A.mul(d, d),
          lambda =
            q === 1 ? A.f(1n, 2n) : A.scale(A.mul(x2, A.f(d2.d, d2.n)), BigInt(q), BigInt(q + 1));
        result.push({
          t,
          q,
          h,
          cost,
          reply: cost,
          ticks,
          score: A.add(A.f(BigInt(t)), A.scale(lambda, BigInt(t * (t - 1)))),
        });
      }
      return result.filter(
        (x) =>
          x.cost <= r.maximumTransmittedQubits &&
          x.reply <= r.maximumClassicalReplyBits &&
          x.q <= r.maximumTotalControlledCalls &&
          x.ticks <= deadline,
      );
    });
    const memo = new Map<string, Value | null>();
    let work = 0,
      stateCount = 0;
    function solve(m: number, Q: number, B: number, C: number, T: number): Value | null {
      if (m === 0) return { score: zero, qubits: 0, reply: 0, calls: 0, ticks: 0 };
      const key = [m, Q, B, C, T].join(':');
      if (memo.has(key)) return memo.get(key) ?? null;
      if (++stateCount > r.maximumStates)
        throw new RangeError('readout replay state budget exceeded');
      let best: Value | null = null;
      for (const o of options) {
        if (++work > r.maximumWork) throw new RangeError('readout replay work budget exceeded');
        if (o.t > m || o.cost > Q || o.reply > B || o.q > C || o.ticks > T) continue;
        const rest = solve(m - o.t, Q - o.cost, B - o.reply, C - o.q, T - o.ticks);
        if (!rest) continue;
        const candidate = {
          score: A.add(rest.score, objective(o.t, o.score)),
          qubits: rest.qubits + o.cost,
          reply: rest.reply + o.reply,
          calls: rest.calls + o.q,
          ticks: rest.ticks + o.ticks,
        };
        if (
          !best ||
          cmp(candidate.score, best.score) < 0n ||
          (cmp(candidate.score, best.score) === 0n &&
            (candidate.qubits - best.qubits ||
              candidate.reply - best.reply ||
              candidate.calls - best.calls ||
              candidate.ticks - best.ticks) < 0)
        )
          best = candidate;
      }
      memo.set(key, best);
      return best;
    }
    const best = solve(
      N,
      r.maximumTransmittedQubits,
      r.maximumClassicalReplyBits,
      r.maximumTotalControlledCalls,
      deadline,
    );
    if (!best) return mismatch('claimed plan is infeasible');
    let pairs = 0,
      qubits = 0,
      reply = 0,
      calls = 0,
      ticks = 0,
      score = zero;
    for (const x of c.batches) {
      const o = options.find((o) => o.t === x.pairs && o.q === x.queries);
      if (
        !o ||
        JSON.stringify([
          x.tagQubits,
          x.transmittedQubits,
          x.classicalReplyBits,
          x.declaredTicks,
          x.varianceScore,
        ]) !== JSON.stringify([o.h, o.cost, o.reply, o.ticks, serializeSignedRational(o.score)])
      )
        return mismatch('selected finite clock option differs');
      pairs += o.t;
      qubits += o.cost;
      reply += o.reply;
      calls += o.q;
      ticks += o.ticks;
      score = A.add(score, objective(o.t, o.score));
    }
    let variance = zero,
      weightSum = zero;
    for (const x of c.batches) {
      const batchScore = f(x.varianceScore),
        weight = f(x.estimatorWeight),
        expected =
          weighting === 'pair-count'
            ? A.f(BigInt(x.pairs), BigInt(N))
            : A.f(BigInt(x.pairs * x.pairs) * batchScore.d * score.d, -batchScore.n * score.n);
      if (cmp(weight, expected) !== 0n || weight.n < 0n)
        return mismatch('certified estimator weight differs');
      weightSum = A.add(weightSum, weight);
      variance = A.add(
        variance,
        A.scale(A.mul(A.mul(weight, weight), batchScore), 1n, BigInt(x.pairs * x.pairs)),
      );
    }
    const lower =
      weighting === 'pair-count' ? A.scale(score, 1n, BigInt(N * N)) : A.f(score.d, -score.n);
    if (cmp(weightSum, one) !== 0n || cmp(variance, lower) !== 0n)
      return mismatch('normalized weighted estimator variance differs');
    const failureRaw = A.scale(variance, eps.d * eps.d, eps.n * eps.n),
      failure = cmp(failureRaw, one) > 0n ? one : failureRaw;
    if (
      pairs !== N ||
      qubits !== best.qubits ||
      reply !== best.reply ||
      calls !== best.calls ||
      ticks !== best.ticks ||
      cmp(score, best.score) !== 0n ||
      JSON.stringify([
        p.status,
        p.scope,
        c.estimatorWeighting,
        c.transmittedQubits,
        c.classicalReplyBits,
        c.controlledCalls,
        c.totalDeclaredTicks,
        c.completeDeclaredTimeConstrainedFamilyOptimalityEstablished,
        c.worstCaseVarianceUpper,
        c.chebyshevFailureUpper,
        c.meetsDeclaredFailureTarget,
        c.completeDeclaredFiniteFamilyOptimalityEstablished,
        c.independentBatchSamplesRequired,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-optimal-exact-distributed-readout-multibudget',
          'exact-rational-finite-distributed-readout-multiple-resource-caps',
          weighting,
          qubits,
          reply,
          calls,
          timing ? ticks : null,
          timing !== undefined,
          serializeSignedRational(variance),
          serializeSignedRational(failure),
          cmp(failure, alpha) <= 0n,
          true,
          true,
          false,
        ])
    )
      return mismatch('exact multibudget optimum or guarantee differs');
    return {
      status: 'verified-optimal-exact-distributed-readout-multibudget' as const,
      certificate: {
        transmittedQubits: qubits,
        classicalReplyBits: reply,
        controlledCalls: calls,
        estimatorWeighting: weighting,
        totalDeclaredTicks: timing ? ticks : null,
        worstCaseVarianceUpper: serializeSignedRational(variance),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (
      e instanceof RangeError &&
      (e.message.includes('integer budget exceeded') || e.message.includes('readout replay'))
    )
      return {
        status: 'distributed-readout-multibudget-replay-work-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
