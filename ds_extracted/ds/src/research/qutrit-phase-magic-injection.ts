import { createHash } from 'node:crypto';
const mod = (x: number, p: number) => ((x % p) + p) % p;
export interface QutritPhaseMagicInjectionRequest {
  /** Equal-amplitude resource phases in powers of exp(2*pi*i/9). */
  readonly resourcePhaseExponents: readonly number[];
  /** Desired diagonal gate phases in the same primitive ninth root. */
  readonly targetPhaseExponents: readonly number[];
}
/** Exact branch phase replay for data-controlled SUM into an equal-amplitude
 * qutrit magic state measured in the computational basis. Recover using a
 * diagonal centered Clifford Z^z P^h, modulo an explicitly recorded global phase. */
export function certifyQutritPhaseMagicInjection(input: QutritPhaseMagicInjectionRequest) {
  const r = structuredClone(input);
  if (
    [r.resourcePhaseExponents, r.targetPhaseExponents].some(
      (row) =>
        row.length !== 3 || Array.from(row).some((v) => !Number.isInteger(v) || v < 0 || v >= 9),
    )
  )
    throw new RangeError('Invalid canonical qutrit ninth-root phase program');
  const scope =
    'exact-ideal-equal-amplitude-qutrit-sum-injection-branch-clifford-phase-proof' as const;
  const branches = [];
  for (let outcome = 0; outcome < 3; outcome++) {
    const raw = Array.from({ length: 3 }, (_, j) => r.resourcePhaseExponents[mod(outcome - j, 3)]!);
    const needed = raw.map((v, j) => mod(r.targetPhaseExponents[j]! - v, 9));
    const relative = needed.map((v) => mod(v - needed[0]!, 9));
    if (relative.some((v) => v % 3 !== 0))
      return {
        status: 'non-clifford-branch-correction-required' as const,
        scope,
        certificate: null,
        failedOutcome: outcome,
      };
    const u = relative[1]! / 3,
      v = relative[2]! / 3,
      z = mod(v - u, 3),
      h = mod(2 * (u - z), 3);
    const correction = Array.from({ length: 3 }, (_, j) => 3 * mod(z * j + 2 * h * j * j, 3));
    if (
      raw.some(
        (phase, j) => mod(phase + correction[j]! + needed[0]!, 9) !== r.targetPhaseExponents[j],
      )
    )
      throw new Error('Exact qutrit injection Clifford branch replay mismatch');
    branches.push({
      outcome,
      rawPhaseExponents: raw,
      centeredPhasePower: h,
      logicalZPower: z,
      globalRecoveryPhaseExponent: needed[0]!,
      correctedPhaseExponents: raw.map((phase, j) => mod(phase + correction[j]! + needed[0]!, 9)),
      idealOutcomeProbability: { numerator: '1', denominator: '3' },
    });
  }
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      injectionDigest: createHash('sha256')
        .update(JSON.stringify([r, branches]))
        .digest('hex'),
      targetPhaseExponents: [...r.targetPhaseExponents],
      branches,
      idealMagicStateRequired: true as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
