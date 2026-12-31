import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyComplexDephasingOneBitPartition } from './complex-dephasing-one-bit-partition-proof-replay.js';
import { verifyComplexDephasingCyclePacking } from './complex-dephasing-cycle-packing-replay.js';
import type {
  ComplexDephasingPartitionCycleRefinementRequest,
  refineComplexDephasingPartitionCycleBounds,
} from './complex-dephasing-partition-cycle-refinement.js';
export type ComplexDephasingPartitionCycleRefinementReport = ReturnType<
  typeof refineComplexDephasingPartitionCycleBounds
>;
/** Replay all original partition witnesses and independently reconstruct each
 * grouped correlation matrix and cycle-refined complete upper envelope. */
export function verifyComplexDephasingPartitionCycleBounds(
  input: ComplexDephasingPartitionCycleRefinementRequest,
  claimed: ComplexDephasingPartitionCycleRefinementReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumPackingWorkPerCell, 1, 10000000) ||
    !safe(r.maximumTotalPackingWork, 1, 100000000) ||
    r.cycleMenus.length > 512 ||
    new Set(r.cycleMenus.map((x) => x.mask)).size !== r.cycleMenus.length
  )
    throw new RangeError('Invalid cycle refinement replay budget');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    base = verifyComplexDephasingOneBitPartition(r.partition, c.basePartitionProof),
    d = c.basePartitionProof.certificate;
  if (
    !base.certificate ||
    Object.is(d, null) ||
    JSON.stringify(base) !== JSON.stringify(c.independentBaseReplay) ||
    r.cycleMenus.reduce((sum, x) => sum + x.cells.length, 0) * r.maximumPackingWorkPerCell >
      r.maximumTotalPackingWork ||
    r.cycleMenus.length !== d.rows.length ||
    c.rows.length !== d.rows.length
  )
    return mismatch('complete base or aggregate cycle budget differs');
  const A = boundedComplexRational(r.partition.maxIntegerBits),
    zero = A.f(0n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    dimension = r.partition.labels[0]!.weightedCorrelation.length;
  try {
    const menus = new Map(r.cycleMenus.map((x) => [x.mask, x.cells]));
    let maxLower: SignedRational | null = null,
      maxUpper: SignedRational | null = null,
      selected: number | null = null;
    for (const [i, row] of d.rows.entries()) {
      const actual = c.rows[i]!,
        menu = menus.get(row.mask);
      if (
        menu?.length !== row.cells.length ||
        actual.mask !== row.mask ||
        actual.cells.length !== row.cells.length
      )
        return mismatch('complete canonical partition population differs');
      let upper = zero,
        lower = zero;
      for (const [j, cell] of row.cells.entries()) {
        const grouped = Array.from({ length: dimension }, () =>
            Array.from({ length: dimension }, () => A.zero),
          ),
          ids: string[] = [];
        for (const [k, label] of r.partition.labels.entries())
          if (((row.mask >> k) & 1) === j) {
            ids.push(label.id);
            for (let u = 0; u < dimension; u++)
              for (let v = 0; v < dimension; v++)
                grouped[u]![v] = A.cadd(grouped[u]![v]!, A.pc(label.weightedCorrelation[u]![v]!));
          }
        const x = actual.cells[j]!,
          v = verifyComplexDephasingCyclePacking(
            {
              weightedCorrelation: grouped.map((row) => row.map(A.serialize)),
              maxIntegerBits: r.partition.maxIntegerBits,
              candidateCycles: menu[j]!,
              maximumPackingWork: r.maximumPackingWorkPerCell,
            },
            x.packingProof,
          ),
          w = cell.proof.certificate;
        if (
          !v.certificate ||
          !w ||
          JSON.stringify([ids, v]) !== JSON.stringify([x.labelIds, x.independentPackingReplay])
        )
          return mismatch('cell cycle evidence differs');
        const lo = parse(w.primalFidelity),
          dual = parse(w.dualFidelityUpperBound),
          cycle = parse(v.certificate.cycleRefinedUpperBound),
          hi = cmp(dual, cycle) <= 0n ? dual : cycle;
        if (
          cmp(lo, hi) > 0n ||
          JSON.stringify(x.refinedUpper) !== JSON.stringify(serializeSignedRational(hi))
        )
          return mismatch('cell refined bound differs');
        lower = A.add(lower, lo);
        upper = A.add(upper, hi);
      }
      if (
        JSON.stringify([actual.lower, actual.refinedUpper]) !==
        JSON.stringify([serializeSignedRational(lower), serializeSignedRational(upper)])
      )
        return mismatch('partition refined envelope differs');
      if (!maxLower || cmp(lower, maxLower) > 0n) {
        maxLower = lower;
        selected = row.mask;
      }
      if (!maxUpper || cmp(upper, maxUpper) > 0n) maxUpper = upper;
    }
    if (!maxLower || !maxUpper || selected === null || cmp(maxLower, maxUpper) > 0n)
      return mismatch('complete envelope impossible');
    const exact = cmp(maxLower, maxUpper) === 0n;
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.selectedMask,
        c.bestFidelityLowerBound,
        c.refinedGlobalUpperBound,
        c.exactGlobalOptimum,
        c.completeOneBitPartitionOptimalityEstablished,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        exact
          ? 'certified-cycle-refined-one-bit-partition-optimum'
          : 'certified-cycle-refined-one-bit-partition-bracket',
        'complete-one-bit-dephasing-cycle-refined-partition-envelope',
        selected,
        serializeSignedRational(maxLower),
        serializeSignedRational(maxUpper),
        exact ? serializeSignedRational(maxLower) : null,
        exact,
        false,
      ])
    )
      return mismatch('global cycle refined envelope or scope differs');
    return {
      status: 'verified-cycle-refined-one-bit-partition-envelope' as const,
      certificate: {
        selectedMask: selected,
        bestFidelityLowerBound: serializeSignedRational(maxLower),
        refinedGlobalUpperBound: serializeSignedRational(maxUpper),
        exactGlobalOptimum: exact ? serializeSignedRational(maxLower) : null,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'partition-cycle-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
