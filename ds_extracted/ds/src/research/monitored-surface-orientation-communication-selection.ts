import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyMonitoredSurfaceLayoutCommunicationCost,
  type MonitoredSurfaceLayoutCommunicationCostRequest,
} from './monitored-surface-layout-communication-cost.js';
import { verifyMonitoredSurfaceLayoutCommunicationCost } from './monitored-surface-layout-communication-cost-replay.js';
export interface MonitoredSurfaceOrientationCommunicationSelectionRequest {
  readonly orientations: ReadonlyArray<{
    readonly id: string;
    readonly layoutModel: MonitoredSurfaceLayoutCommunicationCostRequest;
  }>;
  readonly sharedBitBudget: number;
  readonly maximumAggregatePopulation: number;
  readonly maxRationalBits: number;
}
/** Compare finite declared public-layout ensembles under both common bit
 * budget and common fidelity target. Report ties and actual rank reversal. */
export function certifyMonitoredSurfaceOrientationCommunicationSelection(
  input: MonitoredSurfaceOrientationCommunicationSelectionRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-monitored-orientation-linear-communication-selection' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.orientations.length, 2, 8) ||
    !safe(r.sharedBitBudget, 0, 6) ||
    !safe(r.maximumAggregatePopulation, 1, 100000000) ||
    new Set(r.orientations.map((x) => x.id)).size !== r.orientations.length ||
    r.orientations.some(
      (x) =>
        !x.id ||
        x.layoutModel.maximumBits < r.sharedBitBudget ||
        !safe(x.layoutModel.maximumAggregatePopulation, 1, 100000000),
    )
  )
    throw new RangeError('Invalid finite orientation selection caps');
  if (
    r.orientations.reduce((sum, x) => sum + BigInt(x.layoutModel.maximumAggregatePopulation), 0n) >
    BigInt(r.maximumAggregatePopulation)
  )
    return {
      status: 'monitored-orientation-aggregate-population-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(r.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    target = f(r.orientations[0]!.layoutModel.targetFidelity);
  if (r.orientations.some((x) => cmp(f(x.layoutModel.targetFidelity), target) !== 0n))
    throw new RangeError('Common fidelity target required');
  try {
    const rows = [];
    let bestBudget: SignedRational | null = null,
      budgetWinners: string[] = [],
      minimumCost: number | null = null,
      costWinners: string[] = [];
    for (const x of r.orientations) {
      const proof = certifyMonitoredSurfaceLayoutCommunicationCost(x.layoutModel),
        replay = verifyMonitoredSurfaceLayoutCommunicationCost(x.layoutModel, proof);
      if (!proof.certificate || !replay.certificate)
        return {
          status: 'monitored-orientation-cost-proof-withheld' as const,
          scope,
          certificate: null,
        };
      const fidelity = f(replay.certificate.curve[r.sharedBitBudget]!.layoutAveragedFidelity),
        bits = replay.certificate.minimumBits;
      if (bestBudget === null || cmp(fidelity, bestBudget) > 0n) {
        bestBudget = fidelity;
        budgetWinners = [];
      }
      if (cmp(fidelity, bestBudget) === 0n) budgetWinners.push(x.id);
      if (bits !== null) {
        if (minimumCost === null || bits < minimumCost) {
          minimumCost = bits;
          costWinners = [];
        }
        if (bits === minimumCost) costWinners.push(x.id);
      }
      rows.push({
        id: x.id,
        proof,
        replay,
        fidelityAtSharedBudget: serializeSignedRational(fidelity),
        minimumBits: bits,
      });
    }
    if (bestBudget === null) throw new Error('Complete orientation population invariant');
    return {
      status: 'certified-monitored-orientation-linear-communication-selection' as const,
      scope,
      certificate: {
        rows,
        sharedBitBudget: r.sharedBitBudget,
        maximumFidelityAtSharedBudget: serializeSignedRational(bestBudget),
        bestFidelityOrientationIds: budgetWinners,
        minimumBits: minimumCost,
        leastCostOrientationIds: costWinners,
        strictBudgetTargetPreferenceReversal:
          budgetWinners.length === 1 &&
          costWinners.length === 1 &&
          budgetWinners[0] !== costWinners[0],
        completeDeclaredOrientationSelectionEstablished: true as const,
        arbitraryCommunicationOptimalityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-orientation-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
