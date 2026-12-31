import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface DistributedReadoutExactMultibudgetRequest {
  readonly qubitsPerRegister: number;
  readonly pairs: number;
  readonly coherentPairLimit: number;
  readonly maximumTransmittedQubits: number;
  readonly maximumClassicalReplyBits: number;
  readonly maximumTotalControlledCalls: number;
  readonly maximumClockQueriesPerBatch: number;
  readonly epsilon: { readonly numerator: string; readonly denominator: string };
  readonly failureTarget: { readonly numerator: string; readonly denominator: string };
  readonly maximumStates: number;
  readonly maximumWork: number;
  readonly maxRationalBits: number;
  readonly weighting?: 'pair-count' | 'inverse-variance-upper';
  readonly serialTiming?: {
    readonly directQubitTicks: number;
    readonly controlledCallTicks: number;
    readonly classicalReplyBitTicks: number;
    readonly maximumDeadlineTicks: number;
  };
}
interface Option {
  t: number;
  q: number;
  h: number;
  cost: number;
  reply: number;
  ticks: number;
  score: SignedRational;
  objective: SignedRational;
}
interface State {
  qubits: number;
  reply: number;
  calls: number;
  ticks: number;
  score: SignedRational;
  previous: State | null;
  option: Option | null;
}
/** Exact rational variance upper-bound optimization under simultaneous finite
 * coherent-pair, communication, classical reply and controlled-call caps.
 * Uses the conservative sine-clock variance bound, not an ideal-device claim. */
export function optimizeDistributedReadoutExactMultibudget(
  input: DistributedReadoutExactMultibudgetRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-rational-finite-distributed-readout-multiple-resource-caps' as const,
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
    throw new RangeError('Invalid finite multibudget readout request');
  const timing = r.serialTiming;
  const weighting = r.weighting ?? 'pair-count';
  if (!['pair-count', 'inverse-variance-upper'].includes(weighting))
    throw new RangeError('Invalid estimator weighting');
  if (
    timing &&
    (!safe(timing.directQubitTicks, 1, 1000000) ||
      !safe(timing.controlledCallTicks, 1, 1000000) ||
      !safe(timing.classicalReplyBitTicks, 0, 1000000) ||
      !safe(timing.maximumDeadlineTicks, 1, Number.MAX_SAFE_INTEGER))
  )
    throw new RangeError('Invalid readout declared serial timing');
  const deadline = timing?.maximumDeadlineTicks ?? 0;
  const A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    eps = f(r.epsilon),
    alpha = f(r.failureTarget);
  if (eps.n <= 0n || eps.n > eps.d || alpha.n <= 0n || alpha.n > alpha.d)
    throw new RangeError('Invalid finite readout accuracy or failure target');
  const N = r.pairs,
    n = r.qubitsPerRegister,
    key = (x: State) => [x.qubits, x.reply, x.calls, x.ticks].join(':');
  const objective = (t: number, score: SignedRational) =>
    weighting === 'pair-count' ? score : A.f(-BigInt(t * t) * score.d, score.n);
  try {
    const options: Option[] = [];
    for (let t = 1; t <= r.coherentPairLimit; t++) {
      const direct = t * n;
      const directTicks = timing ? direct * timing.directQubitTicks : 0;
      if (direct <= r.maximumTransmittedQubits && directTicks <= deadline)
        options.push({
          t,
          q: 0,
          h: 0,
          cost: direct,
          reply: 0,
          ticks: directTicks,
          score: A.f(BigInt(t)),
          objective: objective(t, A.f(BigInt(t))),
        });
      if (t === 1) continue;
      const h = 1 + Math.ceil(Math.log2(t));
      for (let q = 1; q <= r.maximumClockQueriesPerBatch; q++) {
        const cost = q * (2 * n + h);
        if (
          (!timing && cost >= direct) ||
          cost > r.maximumTransmittedQubits ||
          cost > r.maximumClassicalReplyBits ||
          q > r.maximumTotalControlledCalls
        )
          break;
        const ticks = timing
          ? q * timing.controlledCallTicks + cost * timing.classicalReplyBitTicks
          : 0;
        if (ticks > deadline) break;
        const a = 355n,
          b = 226n * BigInt(q + 1),
          lambda =
            q === 1
              ? A.f(1n, 2n)
              : A.f(BigInt(q) * (2n * a * b) ** 2n, BigInt(q + 1) * (2n * b * b - a * a) ** 2n),
          score = A.add(A.f(BigInt(t)), A.scale(lambda, BigInt(t * (t - 1))));
        options.push({ t, q, h, cost, reply: cost, ticks, score, objective: objective(t, score) });
      }
    }
    const layers = Array.from({ length: N + 1 }, () => new Map<string, State>()),
      root = { qubits: 0, reply: 0, calls: 0, ticks: 0, score: zero, previous: null, option: null };
    layers[0]!.set(key(root), root);
    let work = 0,
      states = 1;
    for (let used = 0; used < N; used++)
      for (const prior of layers[used]!.values())
        for (const option of options) {
          if (++work > r.maximumWork)
            return {
              status: 'distributed-readout-multibudget-work-withheld' as const,
              scope,
              certificate: null,
            };
          const qubits = prior.qubits + option.cost,
            reply = prior.reply + option.reply,
            calls = prior.calls + option.q,
            ticks = prior.ticks + option.ticks,
            m = used + option.t;
          if (
            m > N ||
            qubits > r.maximumTransmittedQubits ||
            reply > r.maximumClassicalReplyBits ||
            calls > r.maximumTotalControlledCalls ||
            ticks > deadline
          )
            continue;
          const next = {
              qubits,
              reply,
              calls,
              ticks,
              score: A.add(prior.score, option.objective),
              previous: prior,
              option,
            },
            k = key(next),
            old = layers[m]!.get(k);
          if (!old || cmp(next.score, old.score) < 0n) {
            if (!old && ++states > r.maximumStates)
              return {
                status: 'distributed-readout-multibudget-state-cap-withheld' as const,
                scope,
                certificate: null,
              };
            layers[m]!.set(k, next);
          }
        }
    const best = [...layers[N]!.values()].sort((x, y) =>
      cmp(x.score, y.score) < 0n
        ? -1
        : cmp(x.score, y.score) > 0n
          ? 1
          : x.qubits - y.qubits || x.reply - y.reply || x.calls - y.calls || x.ticks - y.ticks,
    )[0];
    if (!best)
      return {
        status: 'distributed-readout-multibudget-infeasible' as const,
        scope,
        certificate: null,
      };
    const batches: Array<{
      pairs: number;
      queries: number;
      tagQubits: number;
      transmittedQubits: number;
      classicalReplyBits: number;
      declaredTicks: number;
      varianceScore: ReturnType<typeof serializeSignedRational>;
      estimatorWeight: ReturnType<typeof serializeSignedRational>;
    }> = [];
    for (let current: State | null = best; current?.option; current = current.previous) {
      const x = current.option;
      batches.push({
        pairs: x.t,
        queries: x.q,
        tagQubits: x.h,
        transmittedQubits: x.cost,
        classicalReplyBits: x.reply,
        declaredTicks: x.ticks,
        varianceScore: serializeSignedRational(x.score),
        estimatorWeight: serializeSignedRational(
          weighting === 'pair-count'
            ? A.f(BigInt(x.t), BigInt(N))
            : A.f(-x.objective.n * best.score.d, -x.objective.d * best.score.n),
        ),
      });
    }
    batches.reverse();
    const variance =
        weighting === 'pair-count'
          ? A.scale(best.score, 1n, BigInt(N * N))
          : A.f(best.score.d, -best.score.n),
      failureRaw = A.scale(variance, eps.d * eps.d, eps.n * eps.n),
      failure = cmp(failureRaw, one) > 0n ? one : failureRaw;
    return {
      status: 'certified-optimal-exact-distributed-readout-multibudget' as const,
      scope,
      certificate: {
        batches,
        estimatorWeighting: weighting,
        transmittedQubits: best.qubits,
        classicalReplyBits: best.reply,
        controlledCalls: best.calls,
        totalDeclaredTicks: timing ? best.ticks : null,
        completeDeclaredTimeConstrainedFamilyOptimalityEstablished: timing !== undefined,
        worstCaseVarianceUpper: serializeSignedRational(variance),
        chebyshevFailureUpper: serializeSignedRational(failure),
        meetsDeclaredFailureTarget: cmp(failure, alpha) <= 0n,
        completeDeclaredFiniteFamilyOptimalityEstablished: true as const,
        independentBatchSamplesRequired: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'distributed-readout-multibudget-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
