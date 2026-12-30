import {
  selectPrimeCssProgramRisk,
  type PrimeCssProgramRiskSelectionRequest,
} from './prime-css-program-risk-selection.js';
import { certifyPrimeCssLayerCapacitySchedule } from './prime-css-layer-capacity-schedule.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface PrimeCssDeadlineRiskSelectionRequest extends PrimeCssProgramRiskSelectionRequest {
  readonly maximumParallelGates: number;
  readonly maximumActiveQudits: number;
  readonly maximumScheduledSublayers: number;
  readonly maxOutputLayers: number;
  readonly maxPackingWork: number;
}
/** Independently replay every declared equivalent code-space program,
 * ideal-endpoint gate fault bound and exact barrier-preserving physical
 * capacity schedule. Added idle exposure is not included in the gate risk. */
export function selectPrimeCssDeadlineRisk(input: PrimeCssDeadlineRiskSelectionRequest) {
  const r = structuredClone(input);
  if (
    r.candidates.length < 1 ||
    r.candidates.length > 32 ||
    r.candidates.reduce((s, c) => s + c.operations.length, 0) > 2048 ||
    !Number.isSafeInteger(r.maximumScheduledSublayers) ||
    r.maximumScheduledSublayers < 0 ||
    r.maximumScheduledSublayers > 100000
  )
    throw new RangeError('Invalid bounded prime CSS deadline risk selection');
  const ids = new Set<string>(),
    scope =
      'finite-equivalent-declared-prime-css-capacity-deadline-and-gate-risk-selection-excludes-idle-noise' as const;
  type Valid = {
    id: string;
    failureUpper: Fraction;
    scheduledSublayers: number;
    physicalGateCount: number;
    programDigest: string;
    layerDigest: string;
  };
  const evaluated: Array<
    | Valid
    | {
        id: string;
        reason: 'program-risk-refused' | 'physical-capacity-refused' | 'scheduled-deadline-refused';
      }
  > = [];
  const admitted: Valid[] = [];
  for (const candidate of r.candidates) {
    if (
      typeof candidate.id !== 'string' ||
      !candidate.id.trim() ||
      candidate.id.length > 256 ||
      ids.has(candidate.id)
    )
      throw new RangeError('Invalid or duplicate deadline risk candidate');
    ids.add(candidate.id);
    const risk = selectPrimeCssProgramRisk({ ...r, candidates: [candidate] });
    if (risk.certificate === null)
      return { status: 'program-risk-proof-withheld' as const, scope, certificate: null };
    const selected = risk.certificate.selected;
    if (selected === null) {
      evaluated.push({ id: candidate.id, reason: 'program-risk-refused' });
      continue;
    }
    const schedule = certifyPrimeCssLayerCapacitySchedule({
      program: {
        blocks: r.blocks,
        operations: candidate.operations,
        expectedLogicalImages: r.expectedLogicalImages,
      },
      maximumParallelGates: r.maximumParallelGates,
      maximumActiveQudits: r.maximumActiveQudits,
      maxOutputLayers: r.maxOutputLayers,
      maxPackingWork: r.maxPackingWork,
    });
    if (schedule.certificate === null) {
      if (schedule.status === 'two-qudit-capacity-infeasible') {
        evaluated.push({ id: candidate.id, reason: 'physical-capacity-refused' });
        continue;
      }
      return { status: 'capacity-proof-withheld' as const, scope, certificate: null };
    }
    if (
      schedule.certificate.programDigest !== selected.programDigest ||
      schedule.certificate.physicalGateCount !== selected.physicalGateCount
    )
      throw new Error('Capacity and gate-risk program identity mismatch');
    if (schedule.certificate.scheduledSublayers > r.maximumScheduledSublayers) {
      evaluated.push({ id: candidate.id, reason: 'scheduled-deadline-refused' });
      continue;
    }
    const row = {
      id: candidate.id,
      failureUpper: selected.failureUpper,
      scheduledSublayers: schedule.certificate.scheduledSublayers,
      physicalGateCount: selected.physicalGateCount,
      programDigest: selected.programDigest,
      layerDigest: schedule.certificate.layerDigest,
    };
    admitted.push(row);
    evaluated.push(row);
  }
  const parse = (x: Fraction) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, r.maxRationalBits);
  admitted.sort((a, b) => {
    const x = parse(a.failureUpper),
      y = parse(b.failureUpper),
      d = x.p * y.q - y.p * x.q;
    return d < 0n
      ? -1
      : d > 0n
        ? 1
        : a.scheduledSublayers - b.scheduledSublayers ||
          a.physicalGateCount - b.physicalGateCount ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  return {
    status:
      admitted.length === 0
        ? ('no-admitted-declared-program' as const)
        : ('certified-finite-selection' as const),
    scope,
    certificate: {
      evaluated,
      selected: admitted[0] ?? null,
      idleNoiseIncluded: false as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
