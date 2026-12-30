import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };

/** Exact marked mass under uniform ticket j/D, 1 <= j <= D. This
 * quantifies rounding loss relative to continuous threshold marking. */
export function certifyDiscreteDecoderMarkerMass(
  rows: ReadonlyArray<{
    readonly faultMass: Fraction;
    readonly markThreshold: Fraction;
  }>,
  ticketBits: number,
  maxRationalBits: number,
) {
  if (
    !Number.isSafeInteger(ticketBits) ||
    ticketBits < 1 ||
    ticketBits > 32 ||
    !Number.isSafeInteger(maxRationalBits) ||
    maxRationalBits < 1 ||
    maxRationalBits > 16384 ||
    rows.length > 20000
  )
    throw new RangeError('Invalid bounded discrete decoder marker mass');
  const parse = (x: Fraction) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, maxRationalBits);
  const exact = (p: bigint, q: bigint) => exactProbability(p, q, maxRationalBits);
  const add = (a: ExactProbability, b: ExactProbability) =>
    addExactProbability(a, b, maxRationalBits);
  const multiply = (a: ExactProbability, b: ExactProbability) => exact(a.p * b.p, a.q * b.q);
  const denominator = 1n << BigInt(ticketBits);
  let total = exact(0n, 1n),
    continuous = total,
    discrete = total;
  for (const row of rows) {
    const fault = parse(row.faultMass),
      theta = parse(row.markThreshold);
    total = add(total, fault);
    continuous = add(continuous, multiply(fault, theta));
    const tickets = (denominator * theta.p) / theta.q;
    discrete = add(discrete, multiply(fault, exact(tickets, denominator)));
  }
  const loss = exact(
    continuous.p * discrete.q - discrete.p * continuous.q,
    continuous.q * discrete.q,
  );
  if (loss.p * total.q * denominator > total.p * loss.q)
    throw new Error('Discrete ticket loss exceeds exact quantization bound');
  return {
    ticketBits,
    idealContinuousMarkedMass: serializeExactProbability(continuous),
    discreteMarkedMass: serializeExactProbability(discrete),
    exactQuantizationLoss: serializeExactProbability(loss),
    quantizationLossUpper: serializeExactProbability(exact(total.p, total.q * denominator)),
    scope: 'declared-rational-fault-mass-uniform-discrete-ticket-only' as const,
  };
}
