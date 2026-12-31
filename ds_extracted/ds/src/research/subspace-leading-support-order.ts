import { createHash } from 'node:crypto';
import { buildSubspaceModel } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { validateFiberGroup } from '../core/subspace-kernel-context.js';
import {
  certifySubspaceFiniteDepthAccessibility,
  type SubspaceFiniteDepthAccessibilityRequest,
} from './subspace-finite-depth-accessibility.js';
export interface SubspaceLeadingSupportOrderRequest extends Omit<
  SubspaceFiniteDepthAccessibilityRequest,
  'initialBasisIndices'
> {
  readonly initialBasisIndex: number;
  readonly maxLeadingCoefficientBits: number;
  /** Positive integer multiplier for each actual mixer application. */
  readonly groupAngleMultipliers?: ReadonlyArray<readonly number[]>;
}
/** For a single basis seed, zero cost phases and one common small real
 * mixer angle, all minimal nonidentity-switch paths in equal-sign clique
 * generators have the same leading phase. Count them exactly, so the
 * leading Taylor coefficient cannot cancel. This proves generic support
 * tightness for this restricted circuit family, not controllability. */
export function certifySubspaceLeadingSupportOrder(input: SubspaceLeadingSupportOrderRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (!safe(r.maxLeadingCoefficientBits, 1, 16384))
    throw new RangeError('Invalid bounded leading coefficient size');
  const multipliers = r.groupAngleMultipliers ?? r.layerGroups.map((gs) => gs.map(() => 1));
  if (
    multipliers.length !== r.layerGroups.length ||
    multipliers.some(
      (row, i) => row.length !== r.layerGroups[i]!.length || row.some((v) => !safe(v, 1, 16)),
    )
  )
    throw new RangeError('Invalid bounded positive common-angle multipliers');
  const flatMultipliers = multipliers.flat();
  const scope =
    'single-basis-zero-cost-common-angle-clique-leading-taylor-coefficient-noncancellation' as const;
  const structural = certifySubspaceFiniteDepthAccessibility({
    ...r,
    initialBasisIndices: [r.initialBasisIndex],
  });
  if (structural.certificate === null)
    return { status: 'structural-proof-withheld' as const, scope, certificate: null };
  const model = buildSubspaceModel(r.problem, {
    ...r.buildOptions,
    dimensionCap: r.dimensionCap,
    objectivePrecision: r.buildOptions.objectivePrecision ?? 'exact-centered',
    maxExactCostWork: r.maxWork,
    maxRectangularSwapWork: r.maxWork,
  });
  if (model === null || subspaceModelDigest(model) !== structural.certificate.modelDigest)
    throw new Error('Leading support canonical model mismatch');
  const dim = model.dimension,
    groups = r.layerGroups.flat(),
    INF = groups.length + 1;
  let work = dim * 2,
    order = Array<number>(dim).fill(INF),
    paths = Array<bigint>(dim).fill(0n),
    generatorNormSum = 0n;
  order[r.initialBasisIndex] = 0;
  paths[r.initialBasisIndex] = 1n;
  const check = (v: bigint) => {
    if (v.toString(2).length > r.maxLeadingCoefficientBits)
      throw new RangeError('Leading path coefficient budget exhausted');
    return v;
  };
  try {
    for (const [application, index] of groups.entries()) {
      const scale = BigInt(flatMultipliers[application]!);
      const g = model.mixers[index]!;
      validateFiberGroup(dim, g, 0, model.mixerHamiltonian === 'laplacian');
      if (work + dim * 3 > r.maxWork)
        return { status: 'leading-support-work-exhausted' as const, scope, certificate: null };
      work += dim * 3;
      const nextOrder = [...order],
        nextPaths = [...paths];
      let groupNorm = 0;
      for (let ri = 0; ri < g.runs.length; ri += 2) {
        const start = g.runs[ri]!,
          end = g.runs[ri + 1]!,
          k = end - start;
        groupNorm = Math.max(
          groupNorm,
          model.mixerHamiltonian === 'laplacian' ? (k > 1 ? k : 0) : k - 1,
        );
        let lowest = INF,
          second = INF,
          lowestPaths = 0n,
          secondPaths = 0n;
        for (let j = start; j < end; j++) {
          const i = g.order[j]!,
            d = order[i]!,
            w = paths[i]!;
          if (d === INF) continue;
          if (d < lowest) {
            second = lowest;
            secondPaths = lowestPaths;
            lowest = d;
            lowestPaths = w;
          } else if (d === lowest) lowestPaths = check(lowestPaths + w);
          else if (d < second) {
            second = d;
            secondPaths = w;
          } else if (d === second) secondPaths = check(secondPaths + w);
        }
        for (let j = start; j < end; j++) {
          const i = g.order[j]!;
          let other = lowest,
            otherPaths = lowestPaths;
          if (order[i] === lowest) {
            otherPaths -= paths[i]!;
            if (otherPaths === 0n) {
              other = second;
              otherPaths = secondPaths;
            }
          }
          if (other >= INF || otherPaths === 0n) continue;
          const candidate = other + 1;
          otherPaths = check(otherPaths * scale);
          if (candidate < nextOrder[i]!) {
            nextOrder[i] = candidate;
            nextPaths[i] = otherPaths;
          } else if (candidate === nextOrder[i]) nextPaths[i] = check(nextPaths[i]! + otherPaths);
        }
      }
      generatorNormSum += BigInt(groupNorm) * scale;
      order = nextOrder;
      paths = nextPaths;
    }
    const rows = [];
    for (let i = 0; i < dim; i++)
      if (order[i] !== INF) {
        if (paths[i]! <= 0n) throw new Error('Zero leading coefficient on a reached state');
        const k = order[i]!,
          phase = model.mixerHamiltonian === 'laplacian' ? k % 4 : (4 - (k % 4)) % 4;
        rows.push({
          basisIndex: i,
          leadingOrder: k,
          leadingCoefficientMagnitude: paths[i]!.toString(),
          phasePowerOfI: phase,
        });
      }
    if (
      JSON.stringify(rows.map((r) => r.basisIndex)) !==
      JSON.stringify(structural.certificate.reachableBasisIndices)
    )
      throw new Error('Leading Taylor support differs from structural support');
    return {
      status: 'certified-leading-noncancellation' as const,
      scope,
      certificate: {
        modelDigest: structural.certificate.modelDigest,
        diagnosticDigest: structural.certificate.diagnosticDigest,
        generatorNormSum: generatorNormSum.toString(),
        groupAngleMultipliers: multipliers,
        angleMultiplierDigest: createHash('sha256')
          .update(JSON.stringify([structural.certificate.diagnosticDigest, multipliers]))
          .digest('hex'),
        rows,
        work,
        zeroCostPhasesRequired: true as const,
        commonSmallAngleRequired: true as const,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('Leading path coefficient budget exhausted'))
      return { status: 'leading-coefficient-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
