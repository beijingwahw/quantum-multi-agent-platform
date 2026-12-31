import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  optimizeMonitoredSurfaceOnewayMessages,
  type MonitoredSurfaceOnewayMessageOptimizationRequest,
} from './monitored-surface-oneway-message-optimization.js';
import { verifyMonitoredSurfaceOnewayMessages } from './monitored-surface-oneway-message-optimization-replay.js';
import { optimizeMonitoredSurfaceLinearParity } from './monitored-surface-linear-parity-optimization.js';
import { verifyMonitoredSurfaceLinearParity } from './monitored-surface-linear-parity-optimization-replay.js';
export interface MonitoredSurfaceLinearVersusOnewayRequest {
  readonly arbitrary: MonitoredSurfaceOnewayMessageOptimizationRequest;
  readonly maximumLinearSubspaces: number;
  readonly maximumLinearAggregatePopulation: number;
}
/** Compare complete finite linear and arbitrary deterministic one-way
 * transcript optima on the exact same declared model and bit budget. */
export function certifyMonitoredSurfaceLinearVersusOneway(
  input: MonitoredSurfaceLinearVersusOnewayRequest,
) {
  const r = structuredClone(input),
    model = r.arbitrary.model,
    scope = 'exact-matched-finite-monitored-linear-versus-deterministic-one-way' as const,
    arbitrary = optimizeMonitoredSurfaceOnewayMessages(r.arbitrary),
    av = verifyMonitoredSurfaceOnewayMessages(r.arbitrary, arbitrary),
    lr = {
      model,
      maximumBits: r.arbitrary.maximumBits,
      maximumSubspaces: r.maximumLinearSubspaces,
      maximumAggregatePopulation: r.maximumLinearAggregatePopulation,
    },
    linear = optimizeMonitoredSurfaceLinearParity(lr),
    lv = verifyMonitoredSurfaceLinearParity(lr, linear);
  if (!arbitrary.certificate || !av.certificate || !linear.certificate || !lv.certificate)
    return { status: 'monitored-matched-oneway-proof-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(model.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const delta = A.sub(
      f(av.certificate.maximumPhaseSuccess),
      f(lv.certificate.maximumPhaseSuccess),
    );
    if (delta.n < 0n)
      throw new Error(
        'Linear parity protocols are a subset of arbitrary deterministic one-way protocols',
      );
    return {
      status: 'certified-matched-monitored-linear-versus-oneway' as const,
      scope,
      certificate: {
        arbitraryProof: arbitrary,
        independentArbitraryReplay: av,
        linearProof: linear,
        independentLinearReplay: lv,
        arbitraryMaximumPhaseSuccess: av.certificate.maximumPhaseSuccess,
        linearMaximumPhaseSuccess: lv.certificate.maximumPhaseSuccess,
        phaseSuccessGap: serializeSignedRational(delta),
        conditionalBellFidelityGap: serializeSignedRational(
          A.mul(delta, f(model.declaredSpinSuccess)),
        ),
        strictNonlinearAdvantageForDeclaredModel: delta.n > 0n,
        unrestrictedInteractiveOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-matched-oneway-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
