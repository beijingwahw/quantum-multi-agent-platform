/** arXiv:2612.47042v1 Appendix D.5/D.6.
 * Minimum equal-strength three-qubit ZZ echo with instantaneous X pulses.
 * Exact rational multiples of pi and explicit scalar/local-Z corrections. */
type Triple<T> = readonly [T, T, T];
const signs: ReadonlyArray<Triple<bigint>> = [
  [1n, 1n, 1n],
  [-1n, -1n, 1n],
  [-1n, 1n, -1n],
  [1n, -1n, -1n],
];
const dot = (a: Triple<bigint>, b: Triple<bigint>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mod = (x: bigint, q: bigint) => ((x % q) + q) % q;
const time = (x: Triple<bigint>) => signs.map((v) => -dot(v, x)).reduce((a, b) => (a > b ? a : b));
const show = (p: bigint, q: bigint) => ({ numerator: p.toString(), denominator: q.toString() });
export interface ThreeQubitEchoRequest {
  /** Pair order (12,13,23), angles are numerator*pi/denominator. */
  readonly angleNumerators: Triple<number>;
  readonly denominator: number;
  readonly couplingSign: 1 | -1;
  /** If true, allow pi/2 shifts with explicit exact Pauli/scalar compensation. */
  readonly allowLocalCorrections: boolean;
}
export function optimizeThreeQubitEcho(r: ThreeQubitEchoRequest) {
  const sigma: unknown = r.couplingSign;
  const count: unknown = r.angleNumerators.length;
  if (
    count !== 3 ||
    !r.angleNumerators.every(Number.isSafeInteger) ||
    !Number.isSafeInteger(r.denominator) ||
    r.denominator < 1 ||
    (sigma !== 1 && sigma !== -1) ||
    typeof r.allowLocalCorrections !== 'boolean'
  )
    throw new RangeError('Invalid exact echo angles or controls');
  const q = BigInt(r.denominator),
    s = BigInt(sigma);
  const raw = r.angleNumerators.map((x) => 2n * BigInt(x) * s) as [bigint, bigint, bigint];
  let selected: Triple<bigint> = raw,
    shifts: Triple<bigint> = [0n, 0n, 0n],
    best = time(raw);
  if (r.allowLocalCorrections) {
    // Units pi/(2d), period pi/2 becomes d. Use a centered representative,
    // then enumerate the adjacent lifts. The analytic bound <= q means no
    // lift with any |coordinate| > q can improve (D.8/D.9).
    const folded = raw.map((x) => mod(x + q / 2n, q) - q / 2n) as [bigint, bigint, bigint];
    best = time(folded);
    selected = folded;
    for (const a of [-1n, 0n, 1n])
      for (const b of [-1n, 0n, 1n])
        for (const c of [-1n, 0n, 1n]) {
          const candidate: Triple<bigint> = [
            folded[0] + a * q,
            folded[1] + b * q,
            folded[2] + c * q,
          ];
          const t = time(candidate);
          if (t < best) {
            best = t;
            selected = candidate;
          }
        }
    if (best > q) throw new Error('Echo local-lift bound contradicted');
    shifts = selected.map((x, i) => s * ((x - raw[i]!) / q)) as [bigint, bigint, bigint];
  }
  const intervals = signs.flatMap((v, i) => {
    const duration = best + dot(v, selected);
    if (duration < 0n) throw new Error('Negative echo interval certificate');
    return duration === 0n
      ? []
      : [{ xConjugationQubit: i === 0 ? null : i - 1, scaledDuration: show(duration, 8n * q) }];
  });
  const correction = [
    mod(shifts[0] + shifts[1], 2n) === 1n,
    mod(shifts[0] + shifts[2], 2n) === 1n,
    mod(shifts[1] + shifts[2], 2n) === 1n,
  ];
  const correctionPhaseQuarterTurns = Number(mod(-shifts.reduce((a, b) => a + b, 0n), 4n));
  // U_original = i^phase (Z corrections) U_shifted. Verify the exact phase
  // relation on all eight computational basis vectors with integer units.
  for (let basis = 0; basis < 8; basis++) {
    const z = Array.from({ length: 3 }, (_, i) => ((basis >>> i) & 1 ? -1n : 1n));
    const pair: Triple<bigint> = [z[0]! * z[1]!, z[0]! * z[2]!, z[1]! * z[2]!];
    const original = dot(pair, raw) * s,
      shifted = dot(pair, selected) * s;
    const zPhase = correction.reduce((p, b, i) => p + (b && z[i] === -1n ? 2n * q : 0n), 0n);
    if (mod(shifted + BigInt(correctionPhaseQuarterTurns) * q + zPhase - original, 4n * q) !== 0n)
      throw new Error('Echo compensated phase replay failed');
  }
  return {
    rawScaledDuration: show(time(raw), 2n * q),
    minimumScaledDuration: show(best, 2n * q),
    shiftedAngleNumerators: selected.map((x) => (x * s).toString()),
    shiftedAngleDenominator: (2n * q).toString(),
    piOverTwoShifts: shifts.map((x) => x.toString()),
    correctionZ: correction,
    correctionPhaseQuarterTurns,
    intervals,
    scope: 'JT/pi-exact-equal-coupling-instantaneous-X-pulses' as const,
  };
}
