import { createHash } from 'node:crypto';
import {
  compileCzzdRationalChartManifest,
  type CzzdChartManifestRequest,
} from './czzd-rational-chart-manifest.js';
import {
  auditCzzdExactRationalSU8,
  certifyCzzdExactRationalTarget,
} from './czzd-exact-rational-target.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type { GaussianRationalInput } from './bounded-complex-rational.js';
export interface CzzdRationalChartMenuRequest {
  readonly exactTarget: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly manifest: CzzdChartManifestRequest;
  }>;
  readonly precisionBits: number;
  readonly roundingBits: number;
  readonly maxRationalBits: number;
  readonly maxTemplateReplayProducts: number;
  readonly maxRationalizedReplayProducts: number;
  readonly maxCandidateEvaluations: number;
  readonly maxTotalReplayProductReservation: number;
}
/** Exhaust a finite declared candidate menu; rank independently replayed
 * directed target-error certificates. No parameter optimization outside the
 * provided menu, and no universal synthesis assertion. */
export function selectCzzdRationalChartMenu(input: CzzdRationalChartMenuRequest) {
  const r = structuredClone(input),
    scope =
      'complete-declared-finite-CZZD-rational-chart-menu-minimum-certified-error-upper' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.candidates.length, 1, 32) ||
    !safe(r.maxRationalBits, 1, 4096) ||
    !safe(r.precisionBits, 1, 512) ||
    !safe(r.roundingBits, r.precisionBits + 1, 1024) ||
    r.roundingBits + 2 > r.maxRationalBits ||
    !safe(r.maxTemplateReplayProducts, 1, 100_000) ||
    !safe(r.maxRationalizedReplayProducts, 1, 100_000) ||
    !safe(r.maxCandidateEvaluations, 1, 32) ||
    !safe(r.maxTotalReplayProductReservation, 1, 20_000_000)
  )
    throw new RangeError('Invalid CZZD finite chart menu');
  const ids = new Set<string>();
  for (const c of r.candidates) {
    if (
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      ids.has(c.id) ||
      c.manifest.maxRationalBits !== r.maxRationalBits
    )
      throw new RangeError('Invalid duplicate or unmatched CZZD candidate');
    ids.add(c.id);
  }
  const reservation =
    r.candidates.length * (4 * r.maxTemplateReplayProducts + 2 * r.maxRationalizedReplayProducts);
  if (
    r.candidates.length > r.maxCandidateEvaluations ||
    reservation > r.maxTotalReplayProductReservation
  )
    return { status: 'menu-budget-exhausted' as const, scope, certificate: null };
  const target = auditCzzdExactRationalSU8(r.exactTarget, r.maxRationalBits);
  if (target.status !== 'certified-exact-SU8')
    return { status: 'exact-target-not-SU8' as const, scope, certificate: null };
  type Row = {
    id: string;
    manifestDigest: string;
    targetProofDigest: string;
    circuitMatrixDigest: string;
    admitted: boolean;
    operatorErrorUpper: { numerator: string; denominator: string };
  };
  const rows: Row[] = [];
  let selected: Row | null = null,
    best: ReturnType<typeof parseExactProbabilityFraction> | null = null;
  for (const c of r.candidates) {
    const m = compileCzzdRationalChartManifest(c.manifest).certificate,
      p = certifyCzzdExactRationalTarget({
        circuit: { template: m.template, maxTemplateReplayProducts: r.maxTemplateReplayProducts },
        exactTarget: r.exactTarget,
        precisionBits: r.precisionBits,
        roundingBits: r.roundingBits,
        maxRationalizedReplayProducts: r.maxRationalizedReplayProducts,
      });
    if (p.certificate === null)
      return { status: 'candidate-proof-withheld' as const, scope, certificate: null };
    const q = p.certificate.targetProof.certificate,
      row = {
        id: c.id,
        manifestDigest: m.modelDigest,
        targetProofDigest: q.modelDigest,
        circuitMatrixDigest: q.circuitMatrixDigest,
        admitted: p.status === 'strict-exact-target-error-admitted',
        operatorErrorUpper: q.conditionalOperatorErrorUpper,
      };
    rows.push(row);
    // A non-admitted Frobenius upper may exceed one. Rank only admitted values,
    // which are strictly less than 2^-p and thus legitimate probabilities here.
    if (row.admitted) {
      const e = parseExactProbabilityFraction(
        row.operatorErrorUpper.numerator,
        row.operatorErrorUpper.denominator,
        r.maxRationalBits,
      );
      if (best === null || e.p * best.q < best.p * e.q) {
        best = e;
        selected = row;
      }
    }
  }
  return {
    status:
      selected === null
        ? ('no-admitted-candidate-in-declared-menu' as const)
        : ('selected-exact-declared-menu-minimum' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([target.certificate.targetDigest, r.precisionBits, r.roundingBits, rows]),
        )
        .digest('hex'),
      targetDigest: target.certificate.targetDigest,
      rows,
      selectedCandidateId: selected === null ? null : selected.id,
      selectedOperatorErrorUpper: selected === null ? null : selected.operatorErrorUpper,
      completeCandidateCount: rows.length,
      replayProductReservation: reservation,
      optimalOnlyWithinDeclaredAdmittedMenu: true as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
