import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  selectEquivalentCliffordTCircuit,
  type CliffordTEquivalentSelectionRequest,
} from './clifford-t-equivalent-selection.js';
import {
  certifyCliffordTBlock,
  type CertifiedCliffordTBlockRequest,
} from './certified-clifford-t-block.js';

export interface CertifiedPhysicalRewriteSelectionRequest extends Omit<
  CliffordTEquivalentSelectionRequest,
  'candidates'
> {
  readonly candidates: ReadonlyArray<
    CliffordTEquivalentSelectionRequest['candidates'][number] & {
      readonly physical: CertifiedCliffordTBlockRequest['physical'];
    }
  >;
}
/** A cheap symbolic rewrite is not selected until its declared grouped
 * physical unitary, post-block noise, and exact recovery also certify.
 * The encoded basis is fixed across all candidates. */
export function selectCertifiedPhysicalCliffordTRewrite(
  r: CertifiedPhysicalRewriteSelectionRequest,
) {
  if (
    r.candidates.length < 1 ||
    r.candidates.length > 16 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 100_000_000 ||
    !Number.isSafeInteger(r.maxWorkPerCircuit) ||
    r.maxWorkPerCircuit < 1 ||
    r.maxWorkPerCircuit > 10_000_000 ||
    !Number.isSafeInteger(r.logicalQubits) ||
    r.logicalQubits < 1 ||
    r.logicalQubits > 3
  )
    throw new RangeError('Invalid bounded physical rewrite selection');
  const a = boundedComplexRational(r.maxRationalBits),
    k = 2 ** r.logicalQubits;
  const canonical = (vectors: CertifiedCliffordTBlockRequest['physical']['codeVectors']) =>
    JSON.stringify(vectors.map((row) => row.map((v) => a.serialize(a.pc(v)))));
  const first = canonical(r.candidates[0]!.physical.codeVectors);
  for (const c of r.candidates) {
    if (
      c.physical.codeVectors.length !== k ||
      canonical(c.physical.codeVectors) !== first ||
      !Number.isSafeInteger(c.physical.maxWork) ||
      c.physical.maxWork < 1 ||
      c.physical.maxWork > 20_000_000
    )
      throw new RangeError(
        'Physical rewrite candidates must share the same exact code and valid proof allowance',
      );
  }
  const symbolicBudget =
    (r.candidates.length + 1) * r.maxWorkPerCircuit + r.candidates.length * k * k;
  const reservedWork =
    symbolicBudget + r.candidates.reduce((s, c) => s + r.maxWorkPerCircuit + c.physical.maxWork, 0);
  const common = {
    reservedWork,
    scope:
      'finite-equivalent-and-declared-physical-recovery-certified-candidates-not-global-optimum-or-hardware' as const,
  };
  if (reservedWork > r.maxTotalWork)
    return {
      ...common,
      status: 'physical-selection-work-exhausted' as const,
      symbolic: null,
      selected: null,
      candidates: [],
    };
  const symbolic = selectEquivalentCliffordTCircuit({
    ...r,
    candidates: r.candidates.map((c) => ({ id: c.id, operations: c.operations })),
    maxTotalWork: symbolicBudget,
  });
  if (
    symbolic.status === 'reference-not-certified' ||
    symbolic.status === 'total-work-budget-exhausted'
  )
    return {
      ...common,
      status: 'symbolic-reference-not-certified' as const,
      symbolic,
      selected: null,
      candidates: [],
    };
  type Proof = ReturnType<typeof certifyCliffordTBlock>;
  const reports: Array<{
    id: string;
    symbolicCost: number | null;
    equivalent: boolean;
    physicalProof: Proof | null;
  }> = [];
  let best: { id: string; symbolicCost: number; physicalProof: Proof } | null = null;
  for (const c of r.candidates) {
    const s = symbolic.candidates.find((x) => x.id === c.id);
    if (!s?.equivalent || s.symbolicCost === null) {
      reports.push({
        id: c.id,
        symbolicCost: s?.symbolicCost ?? null,
        equivalent: false,
        physicalProof: null,
      });
      continue;
    }
    const physicalProof = certifyCliffordTBlock({
      symbolic: {
        logicalQubits: r.logicalQubits,
        operations: c.operations,
        maxRationalBits: r.maxRationalBits,
        maxWork: r.maxWorkPerCircuit,
      },
      physical: c.physical,
      maxWork: r.maxWorkPerCircuit + c.physical.maxWork,
    });
    reports.push({ id: c.id, symbolicCost: s.symbolicCost, equivalent: true, physicalProof });
    if (
      physicalProof.status === 'exact-grouped-clifford-t-block-certified' &&
      (best === null || s.symbolicCost < best.symbolicCost)
    )
      best = { id: c.id, symbolicCost: s.symbolicCost, physicalProof };
  }
  const unresolved = symbolic.status === 'incomplete-candidate-census';
  return {
    ...common,
    status: unresolved
      ? ('incomplete-symbolic-family' as const)
      : best === null
        ? ('no-declared-physical-rewrite-certified' as const)
        : ('minimum-symbolic-cost-among-declared-physical-certificates' as const),
    symbolic,
    selected: best,
    candidates: reports,
  };
}
