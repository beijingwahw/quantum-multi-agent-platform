import { createHash } from 'node:crypto';
export interface QuadraticSqrt2Coefficient {
  readonly rationalNumerator: number | string;
  readonly sqrt2Numerator: number | string;
  readonly denominator: number | string;
}
export interface AuxiliaryStarGateRequest {
  readonly contextId: string;
  /** Real effective couplings from |110>,|111> to the single auxiliary state. */
  readonly coupling110: QuadraticSqrt2Coefficient;
  readonly coupling111: QuadraticSqrt2Coefficient;
  readonly target: 'toffoli' | 'ccz' | 'cch';
  /** A global phase cannot change the active-sector sign relative to six spectator basis states. */
  readonly correction: 'none' | 'global-pi' | 'control-pair-cz';
  readonly maxIntegerBits: number;
}
type Q = { a: bigint; b: bigint; d: bigint };
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const ser = (q: Q) => ({
  rationalNumerator: q.a.toString(),
  sqrt2Numerator: q.b.toString(),
  denominator: q.d.toString(),
});
/** Exact resonant bright-state reflection at π pulse area in the declared
 * three-level effective model, arXiv:2612.40177v1 Eqs. 9–22. The six spectator
 * states stay fixed, so active-block sign corrections must be controlled.
 * Does not certify the rotating-wave approximation or physical gate noise. */
export function certifyAuxiliaryStarGate(r: AuxiliaryStarGateRequest) {
  const bits = r.maxIntegerBits,
    target: unknown = r.target,
    correction: unknown = r.correction;
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 4096 ||
    !['toffoli', 'ccz', 'cch'].includes(target as string) ||
    !['none', 'global-pi', 'control-pair-cz'].includes(correction as string)
  )
    throw new RangeError('Invalid auxiliary star gate context');
  const bounded = (x: bigint) => {
    if (abs(x).toString(2).length > bits)
      throw new RangeError('Auxiliary star integer budget exceeded');
    return x;
  };
  const integer = (x: number | string) => {
    if (typeof x === 'number') {
      if (!Number.isSafeInteger(x)) throw new RangeError('Invalid auxiliary coupling integer');
      return bounded(BigInt(x));
    }
    if (
      typeof x !== 'string' ||
      x.length > Math.ceil(bits / 3) + 2 ||
      !/^(0|-?[1-9][0-9]*)$/.test(x)
    )
      throw new RangeError('Invalid bounded auxiliary coupling integer');
    return bounded(BigInt(x));
  };
  const q = (a: bigint, b = 0n, d = 1n): Q => {
    if (d === 0n) throw new RangeError('Zero auxiliary field denominator');
    if (d < 0n) {
      a = -a;
      b = -b;
      d = -d;
    }
    const g = gcd(gcd(a, b), d);
    return { a: bounded(a / g), b: bounded(b / g), d: bounded(d / g) };
  };
  const parse = (x: QuadraticSqrt2Coefficient) => {
    const d = integer(x.denominator);
    if (d <= 0n) throw new RangeError('Invalid auxiliary coupling denominator');
    return q(integer(x.rationalNumerator), integer(x.sqrt2Numerator), d);
  };
  const add = (x: Q, y: Q) => q(x.a * y.d + y.a * x.d, x.b * y.d + y.b * x.d, x.d * y.d),
    mul = (x: Q, y: Q) => q(x.a * y.a + 2n * x.b * y.b, x.a * y.b + x.b * y.a, x.d * y.d),
    neg = (x: Q) => q(-x.a, -x.b, x.d),
    sub = (x: Q, y: Q) => add(x, neg(y)),
    inv = (x: Q) => q(x.a * x.d, -x.b * x.d, x.a * x.a - 2n * x.b * x.b),
    div = (x: Q, y: Q) => mul(x, inv(y));
  const eq = (x: Q, y: Q) => x.a === y.a && x.b === y.b && x.d === y.d;
  const zero = q(0n),
    one = q(1n),
    two = q(2n),
    negativeOne = q(-1n),
    sqrtHalf = q(0n, 1n, 2n);
  const g0 = parse(r.coupling110),
    g1 = parse(r.coupling111),
    norm = add(mul(g0, g0), mul(g1, g1));
  if (eq(norm, zero)) throw new RangeError('Auxiliary bright state must have nonzero coupling');
  const v = [g0, g1],
    raw = v.map((x, i) =>
      v.map((y, j) => sub(i === j ? one : zero, div(mul(two, mul(x, y)), norm))),
    );
  const desired =
    r.target === 'toffoli'
      ? [
          [zero, one],
          [one, zero],
        ]
      : r.target === 'ccz'
        ? [
            [one, zero],
            [zero, negativeOne],
          ]
        : [
            [sqrtHalf, sqrtHalf],
            [sqrtHalf, neg(sqrtHalf)],
          ];
  const activeSign = r.correction === 'none' ? one : negativeOne,
    spectator = r.correction === 'global-pi' ? negativeOne : one;
  const corrected = raw.map((row) => row.map((x) => mul(x, activeSign)));
  const relative = corrected.map((row) => row.map((x) => mul(x, spectator)));
  const match = (matrix: Q[][], expected: Q[][]) =>
    matrix.every((row, i) => row.every((x, j) => eq(x, expected[i]![j]!)));
  const activeOpposite = match(
      relative,
      desired.map((row) => row.map(neg)),
    ),
    equivalent = match(relative, desired);
  let trace = mul(q(6n), spectator);
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) trace = add(trace, mul(desired[i]![j]!, corrected[i]![j]!));
  const process = div(mul(trace, trace), q(64n));
  // Householder invariant in exact Q(sqrt(2)): R^T R = I.
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      let x = zero;
      for (let k = 0; k < 2; k++) x = add(x, mul(raw[k]![i]!, raw[k]![j]!));
      if (!eq(x, i === j ? one : zero))
        throw new Error('Auxiliary reflection is not exact orthogonal');
    }
  return {
    modelDigest: createHash('sha256')
      .update(
        JSON.stringify({
          id: r.contextId,
          g0: ser(g0),
          g1: ser(g1),
          target: r.target,
          correction: r.correction,
        }),
      )
      .digest('hex'),
    target: r.target,
    correction: r.correction,
    rawActiveMatrix: raw.map((row) => row.map(ser)),
    correctedActiveMatrix: corrected.map((row) => row.map(ser)),
    spectatorPhase: ser(spectator),
    brightCouplingNormSquared: ser(norm),
    computationalEquivalentUpToGlobalPhase: equivalent,
    oppositeActiveSignDespiteSpectatorMatch: activeOpposite,
    phaseSensitiveSuperpositionFidelity: activeOpposite ? '0' : equivalent ? '1' : null,
    entanglementFidelity: ser(process),
    extraControlPairCZGates: r.correction === 'control-pair-cz' ? 1 : 0,
    effectiveAuxiliaryReturnExact: true,
    evidenceOrigin: 'effective-model' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
