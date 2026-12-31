import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyComplexDephasingOneBitPartition,
  type ComplexDephasingOneBitPartitionProofRequest,
} from './complex-dephasing-one-bit-partition-proof.js';
import { verifyComplexDephasingOneBitPartition } from './complex-dephasing-one-bit-partition-proof-replay.js';
import { certifyComplexDephasingCyclePacking } from './complex-dephasing-cycle-packing.js';
import { verifyComplexDephasingCyclePacking } from './complex-dephasing-cycle-packing-replay.js';
export interface ComplexDephasingPartitionCycleRefinementRequest {
  readonly partition: ComplexDephasingOneBitPartitionProofRequest;
  readonly cycleMenus: ReadonlyArray<{
    readonly mask: number;
    readonly cells: ReadonlyArray<ReadonlyArray<readonly number[]>>;
  }>;
  readonly maximumPackingWorkPerCell: number;
  readonly maximumTotalPackingWork: number;
}
/** Tighten every complete one-bit partition's verified SDP cell upper
 * bound by the independently certified strongest declared cycle packing. */
export function refineComplexDephasingPartitionCycleBounds(
  input: ComplexDephasingPartitionCycleRefinementRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-one-bit-dephasing-cycle-refined-partition-envelope' as const;
  const safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumPackingWorkPerCell, 1, 10000000) ||
    !safe(r.maximumTotalPackingWork, 1, 100000000) ||
    r.cycleMenus.length > 512 ||
    new Set(r.cycleMenus.map((x) => x.mask)).size !== r.cycleMenus.length
  )
    throw new RangeError('Invalid complete cycle refinement budget');
  const count = r.cycleMenus.reduce((sum, x) => sum + x.cells.length, 0);
  if (count * r.maximumPackingWorkPerCell > r.maximumTotalPackingWork)
    return { status: 'partition-cycle-aggregate-work-withheld' as const, scope, certificate: null };
  const proof = certifyComplexDephasingOneBitPartition(r.partition),
    replay = verifyComplexDephasingOneBitPartition(r.partition, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'partition-cycle-base-proof-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(r.partition.maxIntegerBits),
    zero = A.f(0n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    menus = new Map(r.cycleMenus.map((x) => [x.mask, x.cells])),
    labels = new Map(
      r.partition.labels.map((x) => [x.id, x.weightedCorrelation.map((row) => row.map(A.pc))]),
    ),
    d = r.partition.labels[0]!.weightedCorrelation.length;
  if (menus.size !== proof.certificate.rows.length)
    return { status: 'partition-cycle-menu-incomplete' as const, scope, certificate: null };
  try {
    const rows = [];
    let bestLower: SignedRational | null = null,
      globalUpper: SignedRational | null = null,
      selectedMask: number | null = null;
    for (const row of proof.certificate.rows) {
      const menu = menus.get(row.mask);
      if (menu?.length !== row.cells.length)
        return { status: 'partition-cycle-menu-incomplete' as const, scope, certificate: null };
      const cells = [];
      let upper = zero;
      for (const [i, cell] of row.cells.entries()) {
        const B = Array.from({ length: d }, (_, u) =>
            Array.from({ length: d }, (_, v) =>
              A.serialize(
                cell.labelIds.reduce((s, id) => A.cadd(s, labels.get(id)![u]![v]!), A.zero),
              ),
            ),
          ),
          req = {
            weightedCorrelation: B,
            maxIntegerBits: r.partition.maxIntegerBits,
            candidateCycles: menu[i]!,
            maximumPackingWork: r.maximumPackingWorkPerCell,
          },
          result = certifyComplexDephasingCyclePacking(req),
          v = verifyComplexDephasingCyclePacking(req, result);
        if (!result.certificate || !v.certificate || !cell.proof.certificate)
          return {
            status: 'partition-cycle-cell-proof-withheld' as const,
            scope,
            certificate: null,
          };
        const dual = parse(cell.proof.certificate.dualFidelityUpperBound),
          cycle = parse(v.certificate.cycleRefinedUpperBound),
          lo = parse(cell.proof.certificate.primalFidelity),
          hi = cmp(dual, cycle) <= 0n ? dual : cycle;
        if (cmp(hi, lo) < 0n)
          throw new Error('Certified dephasing cell upper bound below verified primal');
        upper = A.add(upper, hi);
        cells.push({
          labelIds: cell.labelIds,
          packingProof: result,
          independentPackingReplay: v,
          refinedUpper: serializeSignedRational(hi),
        });
      }
      const lower = parse(row.lower);
      if (!bestLower || cmp(lower, bestLower) > 0n) {
        bestLower = lower;
        selectedMask = row.mask;
      }
      if (!globalUpper || cmp(upper, globalUpper) > 0n) globalUpper = upper;
      rows.push({
        mask: row.mask,
        cells,
        lower: row.lower,
        refinedUpper: serializeSignedRational(upper),
      });
    }
    if (!bestLower || !globalUpper || selectedMask === null || cmp(bestLower, globalUpper) > 0n)
      throw new Error('Complete refined partition envelope invariant');
    const exact = cmp(bestLower, globalUpper) === 0n;
    return {
      status: exact
        ? ('certified-cycle-refined-one-bit-partition-optimum' as const)
        : ('certified-cycle-refined-one-bit-partition-bracket' as const),
      scope,
      certificate: {
        basePartitionProof: proof,
        independentBaseReplay: replay,
        rows,
        selectedMask,
        bestFidelityLowerBound: serializeSignedRational(bestLower),
        refinedGlobalUpperBound: serializeSignedRational(globalUpper),
        exactGlobalOptimum: exact ? serializeSignedRational(bestLower) : null,
        completeOneBitPartitionOptimalityEstablished: exact,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'partition-cycle-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
