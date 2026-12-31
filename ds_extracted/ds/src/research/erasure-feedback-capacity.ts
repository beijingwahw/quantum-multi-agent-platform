/** Exact finite-blocklength classical message capacity, Wilde
 * arXiv:2610.00440v1, Theorem 4.1, Corollaries 4.3–4.4.
 * No initial entanglement, message-independent erasure patterns,
 * noiseless classical backward feedback, uniform messages. */
export interface ErasureFeedbackCapacityRequest {
  readonly dimension: number;
  readonly messageCount: string;
  readonly errorTolerance: { readonly numerator: string; readonly denominator: string };
  readonly erasures:
    | {
        readonly kind: 'iid';
        readonly transmissions: number;
        readonly probability: { readonly numerator: string; readonly denominator: string };
      }
    | { readonly kind: 'survivor-histogram'; readonly weights: readonly string[] };
}
function natural(s: string, maxDigits = 4096): bigint {
  if (typeof s !== 'string' || s.length > maxDigits || !/^(0|[1-9][0-9]*)$/.test(s))
    throw new RangeError('Invalid unsigned decimal');
  return BigInt(s);
}
function probability(
  p: { readonly numerator: string; readonly denominator: string },
  strict: boolean,
) {
  const n = natural(p.numerator, 32),
    d = natural(p.denominator, 32);
  if (d === 0n || n > d || (strict && n === d)) throw new RangeError('Invalid probability');
  return { n, d };
}
function fraction(n: bigint, d: bigint) {
  let a = n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: (n / a).toString(), denominator: (d / a).toString() };
}
export function auditErasureFeedbackCapacity(r: ErasureFeedbackCapacityRequest) {
  if (!Number.isSafeInteger(r.dimension) || r.dimension < 2 || r.dimension > 65536)
    throw new RangeError('Invalid channel dimension');
  const m = natural(r.messageCount),
    eps = probability(r.errorTolerance, true);
  if (m < 1n) throw new RangeError('At least one message required');
  if (!['iid', 'survivor-histogram'].includes(r.erasures.kind))
    throw new RangeError('Invalid erasure model');
  let weights: bigint[];
  if (r.erasures.kind === 'iid') {
    const t = r.erasures.transmissions,
      p = probability(r.erasures.probability, false);
    if (!Number.isSafeInteger(t) || t < 0 || t > 512)
      throw new RangeError('Invalid bounded blocklength');
    weights = Array<bigint>(t + 1).fill(0n);
    const q = p.d - p.n;
    if (p.n === 0n || q === 0n) weights[p.n === 0n ? t : 0] = p.d ** BigInt(t);
    else {
      weights[0] = p.n ** BigInt(t);
      for (let k = 0; k < t; k++) {
        const numerator = weights[k]! * BigInt(t - k) * q,
          denominator = BigInt(k + 1) * p.n;
        if (numerator % denominator !== 0n) throw new Error('Nonintegral binomial recurrence');
        weights[k + 1] = numerator / denominator;
      }
    }
  } else {
    if (r.erasures.weights.length < 1 || r.erasures.weights.length > 513)
      throw new RangeError('Invalid histogram blocklength');
    weights = r.erasures.weights.map((w) => natural(w));
  }
  const total = weights.reduce((a, b) => a + b, 0n);
  if (total === 0n) throw new RangeError('Empty survivor probability mass');
  let dimension = 1n,
    B = 0n,
    Z = 0n,
    success = 0n,
    cap: bigint | null = null,
    cutoff = -1;
  for (const [k, w] of weights.entries()) {
    success += w * (dimension < m ? dimension : m);
    B += w;
    Z += w * dimension;
    const den = B * eps.d - total * eps.n;
    if (den > 0n) {
      const upper = (Z * eps.d) / den;
      if (cap === null || upper < cap) {
        cap = upper;
        cutoff = k;
      }
    }
    dimension *= BigInt(r.dimension);
  }
  if (cap === null || cap < 1n) throw new Error('Capacity cutoff missing');
  function errorNumerator(messages: bigint) {
    let power = 1n,
      error = 0n;
    for (const w of weights) {
      if (power < messages) error += w * (messages - power);
      power *= BigInt(r.dimension);
    }
    return error;
  }
  const capErr = errorNumerator(cap),
    nextErr = errorNumerator(cap + 1n);
  if (capErr * eps.d > total * cap * eps.n || nextErr * eps.d <= total * (cap + 1n) * eps.n)
    throw new Error('Capacity boundary replay failed');
  return {
    maximumMessages: cap.toString(),
    limitingSurvivorCutoff: cutoff,
    transmissions: weights.length - 1,
    optimalFeedbackAverageSuccess: fraction(success, total * m),
    noFeedbackSuccessConverseUpper: fraction(success, total * m),
    meetsFeedbackAverageErrorTarget: (total * m - success) * eps.d <= total * m * eps.n,
    capacityAverageError: fraction(capErr, total * cap),
    firstInfeasibleAverageError: fraction(nextErr, total * (cap + 1n)),
    scope: 'exact-ideal-classical-feedback-erasure-capacity-not-unassisted-achievability' as const,
  };
}

export interface ErasureFeedbackDeadlineRequest {
  readonly dimension: number;
  readonly messageCount: string;
  readonly errorTolerance: ErasureFeedbackCapacityRequest['errorTolerance'];
  readonly probability: { readonly numerator: string; readonly denominator: string };
  /** Worst-case cycles from sending one symbol until delivery/erasure is known at the receiver. */
  readonly forwardCycles: number;
  /** Worst-case cycles to return an acknowledgement before the next symbol is sent. */
  readonly feedbackCycles: number;
  readonly deadlineCycles: number;
  readonly maxTransmissions: number;
}
/** Minimum serial block length whose ideal average-error bound passes.
 * The final ACK is not charged because this deadline is at the receiver,
 * not a sender-side commit. The plan reserves full block duration even if
 * an individual message can finish early, and does not model actual links. */
export function planErasureFeedbackDeadline(r: ErasureFeedbackDeadlineRequest) {
  const ints = [r.forwardCycles, r.feedbackCycles, r.deadlineCycles, r.maxTransmissions];
  if (
    ints.some((x) => !Number.isSafeInteger(x) || x < 0 || x > 1_000_000_000) ||
    r.forwardCycles < 1 ||
    r.maxTransmissions > 512
  )
    throw new RangeError('Invalid bounded feedback deadline');
  const cap = Math.min(
    r.maxTransmissions,
    Math.floor((r.deadlineCycles + r.feedbackCycles) / (r.forwardCycles + r.feedbackCycles)),
  );
  const block = (n: number) =>
    auditErasureFeedbackCapacity({
      dimension: r.dimension,
      messageCount: r.messageCount,
      errorTolerance: r.errorTolerance,
      erasures: { kind: 'iid', transmissions: n, probability: r.probability },
    });
  const cost = (n: number) => (n === 0 ? 0 : n * r.forwardCycles + (n - 1) * r.feedbackCycles);
  const atCap = block(cap);
  const scope = 'optimal-declared-serial-blocklength-not-hardware-timing' as const;
  if (!atCap.meetsFeedbackAverageErrorTarget)
    return {
      status: 'infeasible-at-deadline' as const,
      maximumTransmissions: cap,
      capacity: atCap,
      scope,
    };
  let lo = -1,
    hi = cap;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (block(mid).meetsFeedbackAverageErrorTarget) hi = mid;
    else lo = mid;
  }
  const candidate = block(hi),
    prior = hi === 0 ? null : block(hi - 1);
  if (
    !candidate.meetsFeedbackAverageErrorTarget ||
    prior?.meetsFeedbackAverageErrorTarget ||
    cost(hi) > r.deadlineCycles
  )
    throw new Error('Blocklength boundary replay failed');
  return {
    status: 'minimum-transmissions' as const,
    maximumTransmissions: cap,
    transmissions: hi,
    receiverDeadlineCycles: cost(hi),
    senderConfirmationCycles: hi === 0 ? 0 : cost(hi) + r.feedbackCycles,
    capacity: candidate,
    previousBlock: prior,
    scope,
  };
}
