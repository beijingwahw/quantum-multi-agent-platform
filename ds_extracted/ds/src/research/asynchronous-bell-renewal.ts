import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
export interface BellRenewalProbability {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface AsynchronousBellRenewalRequest {
  readonly contextId: string;
  /** Independent initial heralds; raw interaction probability includes unheralded loss. */
  readonly nodeA: {
    readonly herald: BellRenewalProbability;
    readonly photonInteraction: BellRenewalProbability;
    readonly memoryRetentionPerAttempt: BellRenewalProbability;
  };
  readonly nodeB: {
    readonly herald: BellRenewalProbability;
    readonly photonInteraction: BellRenewalProbability;
    readonly memoryRetentionPerAttempt: BellRenewalProbability;
  };
  readonly maxWaitAfterAFirst: number;
  readonly maxWaitAfterBFirst: number;
  readonly readoutSuccess: BellRenewalProbability;
  readonly delayConditionedMinimumMemoryFidelity: BellRenewalProbability;
  /** Paper Eq.2 counts j conditional factors. The alternative charges unheralded interactions only for the j−1 failed attempts. */
  readonly waitLossConvention: 'paper-exponent-j' | 'failed-attempts-only';
  readonly attemptTicks: number;
  readonly readoutTicks: number;
  readonly resetTicks: number;
  readonly maxIntegerBits: number;
}
/** Exact finite asymmetric renewal model inspired by arXiv:2609.21961v2
 * Eq.1–3. Renewal begins before the first herald. Full completion, readout
 * acceptance, delay-conditioned quality and cycle time are not interchangeable.
 * Memory fidelity is an expected value conditioned on observed delay, not a
 * measured guarantee for an individual pair. */
export function evaluateAsynchronousBellRenewal(r: AsynchronousBellRenewalRequest) {
  const mode: unknown = r.waitLossConvention;
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256 ||
    (mode !== 'paper-exponent-j' && mode !== 'failed-attempts-only') ||
    [r.maxWaitAfterAFirst, r.maxWaitAfterBFirst].some(
      (k) => !Number.isSafeInteger(k) || k < 0 || k > 1024,
    ) ||
    [r.attemptTicks, r.readoutTicks, r.resetTicks].some((t) => !Number.isSafeInteger(t) || t < 0) ||
    r.attemptTicks < 1
  )
    throw new RangeError('Invalid bounded Bell renewal model');
  const A = boundedComplexRational(r.maxIntegerBits),
    { f, pc, add, sub, mul, scale } = A;
  const zero = f(0n),
    one = f(1n),
    parse = (p: BellRenewalProbability) => {
      const x = pc({
        realNumerator: p.numerator,
        imaginaryNumerator: 0,
        denominator: p.denominator,
      }).re;
      A.contraction(x);
      return x;
    },
    cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    not = (x: R) => sub(one, x),
    div = (a: R, b: R) => f(a.n * b.d, a.d * b.n);
  const node = (n: AsynchronousBellRenewalRequest['nodeA']) => {
    const q = parse(n.herald),
      p = parse(n.photonInteraction),
      s = parse(n.memoryRetentionPerAttempt);
    if (cmp(q, p) > 0n) throw new RangeError('Herald probability exceeds raw photon interaction');
    return { q, p, s };
  };
  const a = node(r.nodeA),
    b = node(r.nodeB),
    readout = parse(r.readoutSuccess),
    threshold = parse(r.delayConditionedMinimumMemoryFidelity),
    same = mul(a.q, b.q),
    aFirst = mul(a.q, not(b.q)),
    bFirst = mul(not(a.q), b.q);
  const bucket = (
    waitingNode: ReturnType<typeof node>,
    storedNode: ReturnType<typeof node>,
    first: R,
    k: number,
  ) => {
    const fail = not(waitingNode.q),
      conditionalNoInteraction = fail.n === 0n ? null : div(not(waitingNode.p), fail);
    let survival = one,
      waitingPower = one,
      interactionPower = one,
      completion = zero,
      qualified = zero,
      fidelityMass = zero,
      attempts = zero;
    const rows: Array<{
      delay: number;
      probabilityGivenFirst: ReturnType<typeof ser>;
      memoryFidelity: ReturnType<typeof ser>;
      qualified: boolean;
    }> = [];
    for (let j = 1; j <= k && first.n > 0n; j++) {
      attempts = add(attempts, waitingPower);
      // q=1 implies the direction is unreachable conditional on exactly one initial herald.
      if (conditionalNoInteraction === null) {
        if (first.n !== 0n) throw new Error('Impossible Bell renewal direction');
        break;
      }
      survival = mul(survival, storedNode.s);
      if (mode === 'paper-exponent-j')
        interactionPower = mul(interactionPower, conditionalNoInteraction);
      const fidelity = scale(add(one, mul(survival, interactionPower)), 1n, 2n),
        mass = mul(waitingPower, waitingNode.q),
        qual = cmp(fidelity, threshold) >= 0n;
      completion = add(completion, mass);
      if (qual) qualified = add(qualified, mass);
      fidelityMass = add(fidelityMass, mul(mass, fidelity));
      rows.push({
        delay: j,
        probabilityGivenFirst: ser(mass),
        memoryFidelity: ser(fidelity),
        qualified: qual,
      });
      if (mode === 'failed-attempts-only')
        interactionPower = mul(interactionPower, conditionalNoInteraction);
      waitingPower = mul(waitingPower, fail);
    }
    return {
      first,
      completion,
      qualified,
      fidelityMass,
      attempts,
      report: {
        reachable: first.n > 0n,
        firstHeraldProbability: ser(first),
        conditionalNoInteractionOnFailedAttempt:
          conditionalNoInteraction === null ? null : ser(conditionalNoInteraction),
        completionGivenFirst: first.n === 0n ? null : ser(completion),
        qualifiedCompletionGivenFirst: first.n === 0n ? null : ser(qualified),
        meanMemoryFidelityGivenCompleted:
          completion.n === 0n ? null : ser(div(fidelityMass, completion)),
        expectedAdditionalAttempts: first.n === 0n ? null : ser(attempts),
        delayBuckets: rows,
      },
    };
  };
  // Stored node determines coherence decay; the other node determines retries and unheralded interactions.
  const da = bucket(b, a, aFirst, r.maxWaitAfterAFirst),
    db = bucket(a, b, bFirst, r.maxWaitAfterBFirst);
  const combine = (x: R, y: R) => add(mul(aFirst, x), mul(bFirst, y));
  const completed = add(same, combine(da.completion, db.completion)),
    qualified = add(same, combine(da.qualified, db.qualified)),
    fidelityMass = add(same, combine(da.fidelityMass, db.fidelityMass)),
    expectedAttempts = add(one, combine(da.attempts, db.attempts));
  const time = add(
    add(scale(expectedAttempts, BigInt(r.attemptTicks)), scale(completed, BigInt(r.readoutTicks))),
    f(BigInt(r.resetTicks)),
  );
  const accepted = mul(completed, readout),
    acceptedQualified = mul(qualified, readout),
    mean = completed.n === 0n ? null : div(fidelityMass, completed);
  const canonical = {
    contextId: r.contextId,
    a: { q: ser(a.q), p: ser(a.p), s: ser(a.s) },
    b: { q: ser(b.q), p: ser(b.p), s: ser(b.s) },
    readout: ser(readout),
    threshold: ser(threshold),
    waitLossConvention: r.waitLossConvention,
    maxWaitAfterAFirst: r.maxWaitAfterAFirst,
    maxWaitAfterBFirst: r.maxWaitAfterBFirst,
    attemptTicks: r.attemptTicks,
    readoutTicks: r.readoutTicks,
    resetTicks: r.resetTicks,
  };
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(canonical)).digest('hex'),
    sameAttemptCompletion: ser(same),
    aFirst: da.report,
    bFirst: db.report,
    completionPerCycle: ser(completed),
    qualityQualifiedCompletionPerCycle: ser(qualified),
    acceptedCompletionPerCycle: ser(accepted),
    acceptedQualityQualifiedPerCycle: ser(acceptedQualified),
    meanMemoryFidelityGivenCompleted: mean === null ? null : ser(mean),
    averageMemoryMeetsThreshold: mean === null ? null : cmp(mean, threshold) >= 0n,
    allCompletedDelayClassesMeetThreshold: cmp(completed, qualified) === 0n && completed.n > 0n,
    expectedAttemptsPerCycle: ser(expectedAttempts),
    expectedTicksPerCycle: ser(time),
    acceptedRatePerTick: ser(div(accepted, time)),
    qualityQualifiedAcceptedRatePerTick: ser(div(acceptedQualified, time)),
    evidenceOrigin: 'declared-model' as const,
    individualObservedFidelityCertified: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}

export type BellRenewalWindowCriterion = 'qualified-rate' | 'average-fidelity-admission';
/** Search every bounded two-direction cutoff using exact cumulative prefix
 * masses; the selected plan is independently replayed by the full evaluator.
 * Average admission deliberately differs from optimizing quality-qualified yield. */
export function optimizeAsynchronousBellWindows(
  r: AsynchronousBellRenewalRequest,
  criterion: BellRenewalWindowCriterion,
  maxCandidatePairs = 16641,
) {
  const declared: unknown = criterion;
  if (
    (declared !== 'qualified-rate' && declared !== 'average-fidelity-admission') ||
    !Number.isSafeInteger(maxCandidatePairs) ||
    maxCandidatePairs < 1 ||
    maxCandidatePairs > 16641 ||
    r.maxWaitAfterAFirst > 128 ||
    r.maxWaitAfterBFirst > 128 ||
    (r.maxWaitAfterAFirst + 1) * (r.maxWaitAfterBFirst + 1) > maxCandidatePairs
  )
    throw new RangeError('Invalid Bell renewal cutoff search budget');
  const full = evaluateAsynchronousBellRenewal(r),
    A = boundedComplexRational(r.maxIntegerBits),
    { f, add, mul, sub, scale, pc } = A,
    zero = f(0n),
    one = f(1n);
  const parse = (p: BellRenewalProbability) =>
    pc({ realNumerator: p.numerator, imaginaryNumerator: 0, denominator: p.denominator }).re;
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    div = (a: R, b: R) => f(a.n * b.d, a.d * b.n);
  type Prefix = { completion: R; qualified: R; fidelityMass: R; attempts: R };
  const prefix = (
    direction: typeof full.aFirst,
    waiting: BellRenewalProbability,
    k: number,
  ): Prefix[] => {
    const out: Prefix[] = [
        { completion: zero, qualified: zero, fidelityMass: zero, attempts: zero },
      ],
      failure = sub(one, parse(waiting));
    let survival = one;
    for (let j = 1; j <= k; j++) {
      const prev = out[j - 1]!;
      if (!direction.reachable) {
        out.push(prev);
        continue;
      }
      const row = direction.delayBuckets[j - 1]!;
      const mass = parse(row.probabilityGivenFirst),
        fidelity = parse(row.memoryFidelity);
      out.push({
        completion: add(prev.completion, mass),
        qualified: row.qualified ? add(prev.qualified, mass) : prev.qualified,
        fidelityMass: add(prev.fidelityMass, mul(mass, fidelity)),
        attempts: add(prev.attempts, survival),
      });
      survival = mul(survival, failure);
    }
    return out;
  };
  const pa = prefix(full.aFirst, r.nodeB.herald, r.maxWaitAfterAFirst),
    pb = prefix(full.bFirst, r.nodeA.herald, r.maxWaitAfterBFirst),
    aFirst = parse(full.aFirst.firstHeraldProbability),
    bFirst = parse(full.bFirst.firstHeraldProbability),
    same = parse(full.sameAttemptCompletion),
    readout = parse(r.readoutSuccess),
    threshold = parse(r.delayConditionedMinimumMemoryFidelity);
  const combine = (x: R, y: R) => add(mul(aFirst, x), mul(bFirst, y));
  let best: { a: number; b: number; score: R } | null = null,
    count = 0,
    admitted = 0;
  for (let i = 0; i < pa.length; i++)
    for (let j = 0; j < pb.length; j++) {
      count++;
      const a = pa[i]!,
        b = pb[j]!,
        completed = add(same, combine(a.completion, b.completion)),
        qualified = add(same, combine(a.qualified, b.qualified)),
        fm = add(same, combine(a.fidelityMass, b.fidelityMass)),
        attempts = add(one, combine(a.attempts, b.attempts));
      if (
        criterion === 'average-fidelity-admission' &&
        (completed.n === 0n || cmp(fm, mul(threshold, completed)) < 0n)
      )
        continue;
      const time = add(
          add(scale(attempts, BigInt(r.attemptTicks)), scale(completed, BigInt(r.readoutTicks))),
          f(BigInt(r.resetTicks)),
        ),
        score = div(mul(criterion === 'qualified-rate' ? qualified : completed, readout), time);
      admitted++;
      if (best === null || cmp(score, best.score) > 0n) best = { a: i, b: j, score };
    }
  const replay =
    best === null
      ? null
      : evaluateAsynchronousBellRenewal({
          ...r,
          maxWaitAfterAFirst: best.a,
          maxWaitAfterBFirst: best.b,
        });
  if (best !== null && replay !== null) {
    const actual = parse(
      criterion === 'qualified-rate'
        ? replay.qualityQualifiedAcceptedRatePerTick
        : replay.acceptedRatePerTick,
    );
    if (cmp(actual, best.score) !== 0n)
      throw new Error('Bell renewal prefix optimum disagrees with independent replay');
  }
  return {
    criterion,
    candidatePairs: count,
    admittedPairs: admitted,
    selected:
      best === null || replay === null
        ? null
        : {
            maxWaitAfterAFirst: best.a,
            maxWaitAfterBFirst: best.b,
            objectiveRatePerTick: ser(best.score),
            replay,
          },
    hardwareAdvantageClaimAllowed: false as const,
  };
}
