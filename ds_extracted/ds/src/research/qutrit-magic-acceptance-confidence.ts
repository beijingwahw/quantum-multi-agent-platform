import {
  certifyHeraldRateConfidence,
  type HeraldRateConfidenceRequest,
} from './independent-herald-rate-confidence.js';
import {
  selectQutritStochasticMagicSupply,
  type QutritStochasticMagicSupplyRequest,
} from './qutrit-stochastic-magic-supply.js';
export interface QutritMagicAcceptanceConfidenceRequest {
  readonly calibration: HeraldRateConfidenceRequest;
  readonly factoryAcceptanceProfileId: string;
  readonly supply: Omit<
    QutritStochasticMagicSupplyRequest,
    'acceptanceNumerator' | 'acceptanceDenominator'
  >;
}
/** Conditional fixed-profile lower confidence endpoint feeds the exact
 * monotone independent acceptance factory deadline model without converting
 * acceptance to a floating average throughput. */
export function certifyQutritMagicAcceptanceConfidence(
  input: QutritMagicAcceptanceConfidenceRequest,
) {
  const r = structuredClone(input);
  if (
    r.calibration.profiles.length !== 1 ||
    r.calibration.profiles[0]?.checkId !== r.factoryAcceptanceProfileId ||
    r.calibration.contextId !== r.supply.contextId
  )
    throw new RangeError('Mismatched homogeneous qutrit factory acceptance profile context');
  const scope =
    'conditional-fixed-n-qutrit-factory-acceptance-confidence-to-exact-declared-deadline-cohort' as const;
  const confidence = certifyHeraldRateConfidence(r.calibration);
  if (confidence.certificate === null)
    return { status: 'acceptance-confidence-withheld' as const, scope, certificate: null };
  const rate = confidence.certificate.rows[0]!.lowerRate,
    n = BigInt(rate.numerator),
    d = BigInt(rate.denominator);
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || d > BigInt(Number.MAX_SAFE_INTEGER))
    return { status: 'acceptance-interface-budget-exhausted' as const, scope, certificate: null };
  const supply = selectQutritStochasticMagicSupply({
    ...r.supply,
    acceptanceNumerator: Number(n),
    acceptanceDenominator: Number(d),
  });
  if (supply.certificate === null)
    return { status: 'typed-supply-proof-withheld' as const, scope, certificate: null };
  return {
    status: supply.status,
    scope,
    certificate: {
      rateConfidence: confidence.certificate,
      lowerAcceptance: rate,
      supply: supply.certificate,
      simultaneousConfidenceLower: confidence.certificate.simultaneousConfidenceLower,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
