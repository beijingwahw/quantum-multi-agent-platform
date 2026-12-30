import { freezeDecoderAuditMarker } from './frozen-decoder-audit-marker.js';
import {
  freezeMultiSectorDecoderAudit,
  type MultiSectorAuditModel,
  type MultiSectorAuditPlan,
} from './multi-sector-decoder-audit.js';
import type { DecoderAuditModel, DecoderAuditPlan } from './decoder-found-mass-audit.js';
import { parseExactProbabilityFraction } from './exact-probability.js';

type Fraction = { readonly numerator: string; readonly denominator: string };
export type DecoderTicketPrecisionRequest = (
  | {
      readonly kind: 'binary';
      readonly model: DecoderAuditModel;
      readonly plans: readonly DecoderAuditPlan[];
    }
  | {
      readonly kind: 'multi-sector';
      readonly model: MultiSectorAuditModel;
      readonly plans: readonly MultiSectorAuditPlan[];
    }
) & {
  readonly maxConfigurations: number;
  readonly minimumTicketBits: number;
  readonly maximumTicketBits: number;
  readonly maximumQuantizationLoss: Fraction;
};

/** The discrete marked mass is nondecreasing on nested dyadic tickets.
 * Exhaust the bounded domain: the first admitted exact loss is minimal. */
export function selectDecoderTicketPrecision(r: DecoderTicketPrecisionRequest) {
  const kind: unknown = r.kind;
  if (kind !== 'binary' && kind !== 'multi-sector')
    throw new RangeError('Invalid decoder marker kind');
  const min = r.minimumTicketBits,
    max = r.maximumTicketBits;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max > 32 || min > max)
    throw new RangeError('Invalid bounded decoder ticket precision range');
  const bits = r.model.maxRationalBits;
  const target = parseExactProbabilityFraction(
    r.maximumQuantizationLoss.numerator,
    r.maximumQuantizationLoss.denominator,
    bits,
  );
  const marker =
    r.kind === 'binary'
      ? (() => {
          const m = freezeDecoderAuditMarker(r.model, r.plans, r.maxConfigurations);
          return { digest: m.artifact.planDigest, mass: m.discreteTicketMass };
        })()
      : (() => {
          const m = freezeMultiSectorDecoderAudit(r.model, r.plans, r.maxConfigurations);
          return { digest: m.planDigest, mass: m.discreteTicketMass };
        })();
  const scope = 'minimum-declared-dyadic-marker-ticket-precision-not-hardware-calibration' as const;
  const checked = [];
  for (let b = min; b <= max; b++) {
    let proof: ReturnType<typeof marker.mass>;
    try {
      proof = marker.mass(b);
    } catch (e) {
      if (
        e instanceof RangeError &&
        /rational bit budget exceeded|integer bound exceeded/.test(e.message)
      )
        return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
      throw e;
    }
    const loss = parseExactProbabilityFraction(
      proof.exactQuantizationLoss.numerator,
      proof.exactQuantizationLoss.denominator,
      bits,
    );
    checked.push(proof);
    if (loss.p * target.q <= target.p * loss.q)
      return {
        status: 'certified-minimum' as const,
        scope,
        certificate: {
          planDigest: marker.digest,
          ticketBits: b,
          maximumQuantizationLoss: r.maximumQuantizationLoss,
          checked,
        },
      };
  }
  return {
    status: 'no-admissible-precision-in-declared-range' as const,
    scope,
    certificate: {
      planDigest: marker.digest,
      ticketBits: null,
      maximumQuantizationLoss: r.maximumQuantizationLoss,
      checked,
    },
  };
}
