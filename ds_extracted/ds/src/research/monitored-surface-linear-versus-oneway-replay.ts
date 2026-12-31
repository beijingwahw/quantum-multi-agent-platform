import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyMonitoredSurfaceOnewayMessages } from './monitored-surface-oneway-message-optimization-replay.js';
import { verifyMonitoredSurfaceLinearParity } from './monitored-surface-linear-parity-optimization-replay.js';
import type {
  MonitoredSurfaceLinearVersusOnewayRequest,
  certifyMonitoredSurfaceLinearVersusOneway,
} from './monitored-surface-linear-versus-oneway.js';
export type MonitoredSurfaceLinearVersusOnewayReport = ReturnType<
  typeof certifyMonitoredSurfaceLinearVersusOneway
>;
/** Replay both complete matched protocol populations and independently
 * recompute the exact finite-model nonlinear versus linear success gap. */
export function verifyMonitoredSurfaceLinearVersusOneway(
  input: MonitoredSurfaceLinearVersusOnewayRequest,
  claimed: MonitoredSurfaceLinearVersusOnewayReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    model = r.arbitrary.model,
    av = verifyMonitoredSurfaceOnewayMessages(r.arbitrary, c.arbitraryProof),
    lv = verifyMonitoredSurfaceLinearParity(
      {
        model,
        maximumBits: r.arbitrary.maximumBits,
        maximumSubspaces: r.maximumLinearSubspaces,
        maximumAggregatePopulation: r.maximumLinearAggregatePopulation,
      },
      c.linearProof,
    ),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !av.certificate ||
    !lv.certificate ||
    JSON.stringify([av, lv]) !==
      JSON.stringify([c.independentArbitraryReplay, c.independentLinearReplay])
  )
    return mismatch('matched complete protocol populations differ');
  const A = boundedComplexRational(model.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const a = f(av.certificate.maximumPhaseSuccess),
      l = f(lv.certificate.maximumPhaseSuccess),
      gap = A.f(a.n * l.d - l.n * a.d, a.d * l.d),
      spin = f(model.declaredSpinSuccess),
      bell = A.f(gap.n * spin.n, gap.d * spin.d);
    if (
      gap.n < 0n ||
      JSON.stringify([
        p.status,
        p.scope,
        c.arbitraryMaximumPhaseSuccess,
        c.linearMaximumPhaseSuccess,
        c.phaseSuccessGap,
        c.conditionalBellFidelityGap,
        c.strictNonlinearAdvantageForDeclaredModel,
        c.unrestrictedInteractiveOptimumEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-matched-monitored-linear-versus-oneway',
          'exact-matched-finite-monitored-linear-versus-deterministic-one-way',
          av.certificate.maximumPhaseSuccess,
          lv.certificate.maximumPhaseSuccess,
          serializeSignedRational(gap),
          serializeSignedRational(bell),
          gap.n > 0n,
          false,
          false,
        ])
    )
      return mismatch('matched finite nonlinear gap or scope differs');
    return {
      status: 'verified-matched-monitored-linear-versus-oneway' as const,
      certificate: {
        phaseSuccessGap: serializeSignedRational(gap),
        conditionalBellFidelityGap: serializeSignedRational(bell),
        strictNonlinearAdvantageForDeclaredModel: gap.n > 0n,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-matched-oneway-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
