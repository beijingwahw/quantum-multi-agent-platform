import {
  auditCssFiniteSingleShotStructure,
  type CssFiniteSingleShotStructuralAuditRequest,
} from './css-finite-single-shot-structural-audit.js';
export interface CssFiniteShadowCapSelectionRequest {
  readonly audit: CssFiniteSingleShotStructuralAuditRequest;
  readonly caps: readonly number[];
  readonly maxCapEvaluations: number;
}
/** Complete finite menu of explicit data closeness caps, preserving the
 * original code, contraction target, locality radius and work policies. */
export function selectCssFiniteShadowClosenessCap(input: CssFiniteShadowCapSelectionRequest) {
  const r = structuredClone(input),
    scope =
      'complete-finite-shadow-data-cap-menu-under-declared-structural-diagnostics-not-theorem-threshold' as const;
  if (
    !Number.isSafeInteger(r.maxCapEvaluations) ||
    r.maxCapEvaluations < 1 ||
    r.maxCapEvaluations > 32 ||
    r.caps.length < 1 ||
    r.caps.length > 32 ||
    new Set(r.caps).size !== r.caps.length ||
    r.caps.some(
      (x) => !Number.isSafeInteger(x) || x < 0 || x > r.audit.shadowContraction.shadow.dataScale,
    )
  )
    throw new RangeError('Invalid finite shadow cap menu');
  if (r.caps.length > r.maxCapEvaluations)
    return { status: 'menu-work-budget-exhausted' as const, scope, certificate: null };
  const rows = [...r.caps]
    .sort((a, b) => a - b)
    .map((cap) => ({
      cap,
      audit: auditCssFiniteSingleShotStructure({
        ...r.audit,
        shadowContraction: {
          ...r.audit.shadowContraction,
          shadow: { ...r.audit.shadowContraction.shadow, maximumDataCloseness: cap },
        },
      }),
    }));
  if (rows.some((x) => x.audit.certificate === null))
    return { status: 'menu-incomplete' as const, scope, certificate: null };
  const codeDigest = rows[0]!.audit.certificate!.codeDigest;
  if (rows.some((x) => x.audit.certificate?.codeDigest !== codeDigest))
    throw new Error('Matched shadow cap code identity mismatch');
  const selected = rows.find((x) => x.audit.status === 'finite-structural-checks-pass') ?? null;
  return {
    status:
      selected === null
        ? ('no-cap-passes-declared-finite-checks' as const)
        : ('selected-complete-menu' as const),
    scope,
    certificate: {
      codeDigest,
      selectedCap: selected?.cap ?? null,
      rows: rows.map((x) => ({
        cap: x.cap,
        status: x.audit.status,
        shadowModelDigest: x.audit.certificate!.shadow.certificate.shadowModelDigest,
        contractionModelDigest: x.audit.certificate!.shadow.certificate.contractionModelDigest,
        localityRadius: x.audit.certificate!.locality.certificate.requiredRadius,
        zeroFaultContraction:
          x.audit.certificate!.shadow.certificate.contraction.certificate.zeroFaultContraction,
      })),
      familyThresholdClaimAllowed: false as const,
    },
  };
}
