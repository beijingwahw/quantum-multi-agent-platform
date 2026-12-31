import {
  certifyFtVectorSyndromeLayout,
  type FtVectorSyndromeLayoutRequest,
} from './ft-vector-syndrome-layout.js';
import { optimizeFtVectorLaneAlignment } from './ft-vector-lane-alignment.js';
import {
  evaluateFtSyndromeAluCost,
  type FtSyndromeAluCostRequest,
} from './ft-syndrome-alu-cost.js';
export interface FtVectorSyndromeCostSelectionRequest extends FtVectorSyndromeLayoutRequest {
  readonly ticks: FtSyndromeAluCostRequest['ticks'];
  readonly maximumSerialTicks: string;
}
/** Select the lower declared serial ALU cost of two verified complete
 * source-packet/layout designs, subject to the memory and tick budgets. */
export function selectFtVectorSyndromeCost(input: FtVectorSyndromeCostSelectionRequest) {
  const { ticks, maximumSerialTicks, ...r } = structuredClone(input);
  if (
    typeof maximumSerialTicks !== 'string' ||
    maximumSerialTicks.length > 24 ||
    !/^(0|[1-9][0-9]*)$/.test(maximumSerialTicks)
  )
    throw new RangeError('Invalid declared syndrome serial tick budget');
  const deadline = BigInt(maximumSerialTicks);
  const aligned = optimizeFtVectorLaneAlignment(r);
  const scope =
    'finite-two-design-declared-serial-syndrome-alu-cost-selection-not-actual-timing' as const;
  if (aligned.certificate === null)
    return { status: 'source-capacity-refused' as const, scope, certificate: null };
  const designs = [
    { id: 'original' as const, result: certifyFtVectorSyndromeLayout(r) },
    {
      id: 'lane-aligned' as const,
      result: certifyFtVectorSyndromeLayout({ ...r, witness: aligned.certificate.witness }),
    },
  ];
  if (designs.some((d) => d.result.status === 'budget-exhausted'))
    return { status: 'layout-budget-exhausted' as const, scope, certificate: null };
  const evaluated = designs.flatMap((d) => {
    const c = d.result.certificate;
    if (c === null) return [];
    const registers = (cycle: number) =>
      c.registerEvidence
        .filter((x) => x.cycle === cycle)
        .map((x) => ({ id: x.id, lanes: x.lanes }));
    const cost = evaluateFtSyndromeAluCost({
      ticks,
      layout: {
        previous: registers(r.previousCycle),
        current: registers(r.currentCycle),
        destinations: c.layout.destinations,
      },
    });
    if (cost.layoutDigest !== c.layout.compiled.digest)
      throw new Error('Syndrome layout cost source identity mismatch');
    return [
      {
        id: d.id,
        layout: c.layout.wordCount,
        sourceGroups: c.layout.sourceGroups,
        cost,
        witnessDigest: c.witnessDigest,
      },
    ];
  });
  const selected =
    evaluated
      .filter((d) => BigInt(d.cost.groupedSerialTicks) <= deadline)
      .sort((a, b) => {
        const diff = BigInt(a.cost.groupedSerialTicks) - BigInt(b.cost.groupedSerialTicks);
        return diff < 0n
          ? -1
          : diff > 0n
            ? 1
            : a.layout - b.layout || (a.id === 'original' ? -1 : 1);
      })[0] ?? null;
  return {
    status:
      selected === null
        ? ('no-admitted-declared-design' as const)
        : ('selected-declared-design' as const),
    scope,
    certificate: {
      sourceModelDigest: aligned.certificate.sourceModelDigest,
      maximumSerialTicks,
      evaluated,
      selected,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
