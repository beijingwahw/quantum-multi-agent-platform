import { createHash } from 'node:crypto';
/** Exact coefficient sampler/error/ideal trial-count ledger for a declared
 * Pauli score gap, motivated by arXiv:2612.40447v1 Eq. 3.3–3.4.
 * No hidden measurement, LWE setup, history-state gap proof, or
 * computational soundness claim is provided by this arithmetic reference. */
export interface PauliScoreTrialBudgetRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly terms: ReadonlyArray<{
    readonly pauli: string;
    readonly numerator: number;
    readonly denominator: number;
  }>;
  readonly gapNumerator: number;
  readonly gapDenominator: number;
  readonly securityParameter: number;
  readonly maxTrials: number;
  readonly maxIntegerBits: number;
}
type F = { p: bigint; q: bigint };
const abs = (x: bigint) => (x < 0n ? -x : x);
const isArray = (v: unknown): boolean => Array.isArray(v);
const gcd = (a: bigint, b: bigint) => {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
export function evaluatePauliScoreTrialBudget(r: PauliScoreTrialBudgetRequest) {
  const {
    contextId,
    qubits: n,
    terms,
    gapNumerator,
    gapDenominator,
    securityParameter,
    maxTrials,
    maxIntegerBits,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    !isArray(terms) ||
    terms.length < 1 ||
    terms.length > 4096 ||
    !Number.isSafeInteger(gapNumerator) ||
    !Number.isSafeInteger(gapDenominator) ||
    gapNumerator < 1 ||
    gapDenominator < 1 ||
    4n * BigInt(gapNumerator) > BigInt(gapDenominator) ||
    !Number.isSafeInteger(securityParameter) ||
    securityParameter < 1 ||
    !Number.isSafeInteger(maxTrials) ||
    maxTrials < 1 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 16384
  )
    throw new RangeError('Invalid bounded Pauli score trial ledger');
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > maxIntegerBits)
      throw new RangeError('Pauli score rational arithmetic budget exceeded');
    return x;
  };
  const f = (p: bigint, q: bigint): F => {
    if (q <= 0n) throw new RangeError('Invalid rational denominator');
    const g = gcd(p, q);
    return { p: check(p / g), q: check(q / g) };
  };
  const add = (a: F, b: F) => f(a.p * b.q + b.p * a.q, a.q * b.q);
  const ser = (a: F) => ({ numerator: a.p.toString(), denominator: a.q.toString() });
  const identity = new Set<string>(),
    gap = f(BigInt(gapNumerator), BigInt(gapDenominator));
  const input = terms
    .map((t) => {
      if (
        typeof t.pauli !== 'string' ||
        t.pauli.length !== n ||
        /[^IXYZ]/.test(t.pauli) ||
        identity.has(t.pauli) ||
        !Number.isSafeInteger(t.numerator) ||
        !Number.isSafeInteger(t.denominator) ||
        t.denominator < 1
      )
        throw new RangeError('Invalid or duplicate Pauli score term');
      identity.add(t.pauli);
      return { pauli: t.pauli, value: f(BigInt(t.numerator), BigInt(t.denominator)) };
    })
    .sort((a, b) => (a.pauli < b.pauli ? -1 : a.pauli > b.pauli ? 1 : 0));
  const mass = input.reduce((s, t) => add(s, f(abs(t.value.p), t.value.q)), f(0n, 1n));
  let B = 1n;
  while (B * mass.q < mass.p) B = check(B * 2n);
  // Each rounded term loses strictly less than a dyadic grid unit.
  let grid = 1n;
  while (grid * gap.p < 16n * BigInt(input.length) * gap.q) grid = check(grid * 2n);
  const rounded = input.map((t) => ({
    pauli: t.pauli,
    original: t.value,
    gridUnits: (t.value.p * grid) / t.value.q,
  }));
  let roundedAbs = 0n,
    error: F = { p: 0n, q: 1n };
  for (const t of rounded) {
    roundedAbs += abs(t.gridUnits);
    error = add(
      error,
      f(abs(t.original.p * grid - t.gridUnits * t.original.q), t.original.q * grid),
    );
  }
  if (roundedAbs > B * grid || 16n * error.p * gap.q > gap.p * error.q)
    throw new Error('Pauli score rounding invariant');
  const gamma = f(gap.p, gap.q * B),
    threshold = f(2n * gamma.q - 3n * gamma.p, 4n * gamma.q);
  const J = check(ceilDiv(64n * BigInt(securityParameter) * gamma.q ** 2n, gamma.p ** 2n));
  const wins = check(ceilDiv(J * threshold.p, threshold.q)),
    samplerDen = check(B * grid);
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        n,
        input.map((t) => [t.pauli, ser(t.value)]),
        ser(gap),
        securityParameter,
      ]),
    )
    .digest('hex');
  return {
    contextDigest: digest,
    scope: 'declared-score-ideal-arithmetic-only' as const,
    scoreGapProven: false as const,
    cryptographicSoundnessCertified: false as const,
    status:
      J <= BigInt(maxTrials)
        ? ('within-trial-budget' as const)
        : ('trial-budget-exceeded' as const),
    coefficientL1: ser(mass),
    normalizationPowerOfTwo: B.toString(),
    dyadicGridDenominator: grid.toString(),
    l1RoundingError: ser(error),
    roundedTerms: rounded.map((t) => ({
      pauli: t.pauli,
      gridUnits: t.gridUnits.toString(),
      sampleWeightNumerator: abs(t.gridUnits).toString(),
    })),
    samplerDenominator: samplerDen.toString(),
    dummyWeightNumerator: (samplerDen - roundedAbs).toString(),
    normalizedGap: ser(gamma),
    idealThreshold: ser(threshold),
    requiredTrials: J.toString(),
    minimumWins: wins.toString(),
  };
}
