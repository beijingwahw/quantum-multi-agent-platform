import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { certifyFiniteBlockCollapseUnionBudget } from './finite-block-collapse-union-budget.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FiniteDistinctQubitLifetimeRiskRequest {
  readonly logicalQubits: number;
  readonly windows: ReadonlyArray<{
    readonly id: string;
    readonly gateIdleFailureUpperBounds: readonly Fraction[];
    readonly precedingTransitionFailureUpperBounds: readonly Fraction[];
  }>;
  readonly temporalDependence: 'independent-exposure-events' | 'arbitrary-dependence';
  readonly blocks: ReadonlyArray<{
    readonly id: string;
    readonly qubits: readonly number[];
    readonly collapseThreshold: number;
  }>;
  readonly circuitCollapseThreshold: number;
  readonly circuitRiskBudget: Fraction;
  readonly maxIntegerBits: number;
}
/** arXiv:2612.42282 Appendix A-E: accumulate lifetime failure bounds per
 * distinct qubit, including preceding transition exposure. Under declared
 * independence use complement products; otherwise a temporal union. Then
 * certify the lifetime block collapse without cross-qubit independence. */
export function certifyFiniteDistinctQubitLifetimeRisk(
  input: FiniteDistinctQubitLifetimeRiskRequest,
) {
  const r = structuredClone(input),
    n = r.logicalQubits,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(b, 1, 4096) ||
    !safe(r.windows.length, 1, 64) ||
    !['independent-exposure-events', 'arbitrary-dependence'].includes(r.temporalDependence) ||
    new Set(r.windows.map((w) => w.id)).size !== r.windows.length ||
    r.windows.some(
      (w) =>
        typeof w.id !== 'string' ||
        !w.id.trim() ||
        w.gateIdleFailureUpperBounds.length !== n ||
        w.precedingTransitionFailureUpperBounds.length !== n,
    )
  )
    throw new RangeError('Invalid finite lifetime failure model');
  const scope =
      'finite-distinct-logical-qubit-lifetime-collapse-risk-with-transition-exposure' as const,
    f = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, b),
    one = exactProbability(1n, 1n, b),
    complement = (x: ExactProbability) => exactProbability(x.q - x.p, x.q, b),
    multiply = (x: ExactProbability, y: ExactProbability) =>
      exactProbability(x.p * y.p, x.q * y.q, b),
    cappedSum = (x: ExactProbability, y: ExactProbability) => {
      const p = x.p * y.q + y.p * x.q,
        q = x.q * y.q;
      return p >= q ? one : exactProbability(p, q, b);
    };
  try {
    const vector = Array<ExactProbability>(n).fill(
      r.temporalDependence === 'arbitrary-dependence' ? exactProbability(0n, 1n, b) : one,
    );
    for (const w of r.windows)
      for (const i of vector.keys()) {
        const g = f(w.gateIdleFailureUpperBounds[i]!),
          t = f(w.precedingTransitionFailureUpperBounds[i]!);
        vector[i] =
          r.temporalDependence === 'arbitrary-dependence'
            ? cappedSum(cappedSum(vector[i]!, g), t)
            : multiply(multiply(vector[i]!, complement(g)), complement(t));
      }
    const lifetime = vector.map((x) =>
        serializeExactProbability(
          r.temporalDependence === 'arbitrary-dependence' ? x : complement(x),
        ),
      ),
      union = certifyFiniteBlockCollapseUnionBudget({
        qubitFailureUpperBounds: lifetime,
        blocks: r.blocks,
        circuitCollapseThreshold: r.circuitCollapseThreshold,
        circuitRiskBudget: r.circuitRiskBudget,
        maxIntegerBits: b,
      });
    if (!union.certificate)
      return { status: 'lifetime-collapse-proof-withheld' as const, scope, certificate: null };
    return {
      status: union.certificate.admitted
        ? ('certified-lifetime-collapse-budget-feasible' as const)
        : ('certified-lifetime-collapse-budget-not-admitted' as const),
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, lifetime, union.certificate.modelDigest]))
          .digest('hex'),
        distinctLogicalQubits: n,
        lifetimeFailureUpperBounds: lifetime,
        collapseProof: union,
        admitted: union.certificate.admitted,
        temporalDependence: r.temporalDependence,
        arbitraryCrossQubitDependenceCovered: true as const,
        hardwareModelEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return {
        status: 'lifetime-risk-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
