import {
  selectSubspaceKernelTargetCost,
  type SubspaceKernelTargetCostRequest,
} from './subspace-kernel-target-cost.js';
import { crosscheckSubspaceStructuralWelfare } from './subspace-structural-welfare-crosscheck.js';
export interface SubspaceKernelTargetWelfareRequest extends SubspaceKernelTargetCostRequest {
  readonly maxIndependentNodes: number;
  readonly maxIndependentWork: number;
  readonly maxScoreReplayWork: number;
}
/** Bind a target-directed minimum declared compact-kernel cost witness to
 * an independent complete exact assignment objective census and per-state
 * original welfare replay. */
export function certifySubspaceKernelTargetWelfare(input: SubspaceKernelTargetWelfareRequest) {
  const r = structuredClone(input),
    scope =
      'minimum-declared-kernel-target-cost-with-independent-exact-assignment-welfare-census' as const;
  const buildOptions = { ...r.buildOptions, objectivePrecision: 'exact-centered' as const };
  const selected = selectSubspaceKernelTargetCost({ ...r, buildOptions });
  if (selected.certificate === null)
    return { status: 'kernel-target-proof-withheld' as const, scope, certificate: null };
  const path = selected.certificate.targetSearch.groupSequence;
  const crosscheck = crosscheckSubspaceStructuralWelfare({
    ...r,
    buildOptions,
    layerGroups: [path],
  });
  if (crosscheck.certificate === null)
    return { status: 'independent-welfare-proof-withheld' as const, scope, certificate: null };
  const replay = crosscheck.certificate.structural,
    source = selected.certificate.targetSearch.structural;
  if (
    replay.modelDigest !== source.modelDigest ||
    replay.diagnosticDigest !== source.diagnosticDigest ||
    replay.final.bestEnergyUnits !== source.final.bestEnergyUnits
  )
    throw new Error('Kernel target welfare witness identity mismatch');
  return {
    status: 'certified-minimum-kernel-cost-exact-welfare-witness' as const,
    scope,
    certificate: {
      kernelTarget: selected.certificate,
      welfare: crosscheck.certificate,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
