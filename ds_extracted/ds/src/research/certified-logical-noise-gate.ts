import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  certifyExactLogicalGateRestriction,
  type ExactLogicalGateRestrictionRequest,
} from './exact-logical-gate-restriction.js';
import { certifyNonpauliRecoveryChannel } from './nonpauli-recovery-channel.js';

export interface CertifiedLogicalNoiseGateRequest extends ExactLogicalGateRestrictionRequest {
  readonly intendedLogicalUnitary: NonNullable<
    ExactLogicalGateRestrictionRequest['intendedLogicalUnitary']
  >;
  /** Positive weighted Kraus terms of a declared post-gate noise channel. */
  readonly postGateNoise: ReadonlyArray<{
    readonly id: string;
    readonly matrix: ReadonlyArray<readonly GaussianRationalInput[]>;
    readonly weight: { readonly numerator: number | string; readonly denominator: number | string };
  }>;
}
/** Compositional exact certificate: physical U preserves the code and
 * implements the intended logical channel; declared noise is CPTP; the
 * independently verified recovery is exact for that error span. */
export function certifyLogicalNoiseGate(r: CertifiedLogicalNoiseGateRequest) {
  const gate = certifyExactLogicalGateRestriction(r),
    common = {
      gate,
      scope: 'exact-declared-ideal-gate-noise-recovery-composition-not-circuit-or-device' as const,
    };
  if (
    gate.status !== 'exact-code-preserving-logical-gate' ||
    gate.certificate.intendedMatch?.matches !== true
  )
    return {
      ...common,
      status: 'intended-logical-gate-not-certified' as const,
      noise: null,
      recovery: null,
    };
  const d = r.codeVectors[0]!.length,
    m = r.postGateNoise.length;
  if (m < 1 || m > 16) throw new RangeError('Invalid declared post-gate noise term count');
  const noiseWork = m * d * d * d + d * d;
  if (gate.requiredWork + noiseWork >= r.maxWork)
    return {
      ...common,
      status: 'noise-work-budget-exhausted' as const,
      noise: null,
      recovery: null,
    };
  const a = boundedComplexRational(r.maxRationalBits),
    seen = new Set<string>();
  const terms = r.postGateNoise.map((e) => {
    if (
      !e.id ||
      seen.has(e.id) ||
      e.matrix.length !== d ||
      e.matrix.some((row) => row.length !== d)
    )
      throw new RangeError('Invalid declared weighted noise term');
    seen.add(e.id);
    const weight = a.pc({
      realNumerator: e.weight.numerator,
      imaginaryNumerator: 0,
      denominator: e.weight.denominator,
    }).re;
    if (weight.n <= 0n) throw new RangeError('Noise Kraus weight must be strictly positive');
    return { matrix: e.matrix.map((row) => row.map(a.pc)), weight };
  });
  for (let i = 0; i < d; i++)
    for (let j = 0; j < d; j++) {
      const entry = terms.reduce(
        (sum, e) =>
          a.cadd(
            sum,
            a.cscale(
              a.dot(
                e.matrix.map((row) => row[i]!),
                e.matrix.map((row) => row[j]!),
              ),
              e.weight.n,
              e.weight.d,
            ),
          ),
        a.zero,
      );
      const expected = i === j ? a.one : a.zero;
      if (a.sub(entry.re, expected.re).n !== 0n || a.sub(entry.im, expected.im).n !== 0n)
        return {
          ...common,
          status: 'noise-not-trace-preserving' as const,
          noise: {
            tracePreserving: false,
            firstMismatch: { row: i, column: j, value: a.serialize(entry) },
          },
          recovery: null,
        };
    }
  const recovery = certifyNonpauliRecoveryChannel({
    codeVectors: r.codeVectors,
    errors: r.postGateNoise.map((e) => ({ id: e.id, family: 'new', matrix: e.matrix })),
    maxRationalBits: r.maxRationalBits,
    maxWork: r.maxWork - gate.requiredWork - noiseWork,
  });
  if (recovery.status !== 'exact-cptp-recovery-certified')
    return {
      ...common,
      status: 'noise-recovery-not-certified' as const,
      noise: { tracePreserving: true },
      recovery,
    };
  const kl = recovery.syndrome.proof;
  if (kl.status !== 'exact-correctable-combined-span')
    throw new Error('Recovered channel lacks exact coherent error proof');
  const total = terms.reduce(
    (sum, e, i) => a.add(sum, a.mul(e.weight, a.pc(kl.certificate.alpha[i]![i]!).re)),
    a.f(0n),
  );
  if (a.sub(total, a.f(1n)).n !== 0n)
    throw new Error('Recovered logical noise normalization mismatch');
  return {
    ...common,
    status: 'exact-intended-logical-channel-certified' as const,
    noise: { tracePreserving: true, logicalNormalization: serializeSignedRational(total) },
    recovery,
    composition: {
      exactLogicalChannel: true as const,
      globalPhaseIrrelevant: true as const,
      logicalClifford: gate.certificate.isLogicalClifford,
    },
  };
}
