import { createHash } from 'node:crypto';
import {
  verifyDirectedCnotHeuristicWitness,
  type DirectedCnotHeuristicRequest,
} from './directed-cnot-heuristic.js';
import type { CnotArc } from './exact-cnot-depth.js';
/** Declared per-arc resource lowering of an exactly verified logical CNOT
 * witness. No inferred code distance, decoder performance, or hardware timing. */
export interface DirectedCnotResourceScheduleRequest {
  readonly contextId: string;
  readonly witnessRequest: DirectedCnotHeuristicRequest;
  readonly layers: readonly CnotArc[][];
  readonly physicalQubitsPerWire: readonly number[];
  readonly arcResources: ReadonlyArray<
    CnotArc & {
      readonly qecCycles: number;
      readonly physicalTwoQubitGates: number;
      readonly logicalFailureUpperNumerator: number;
      readonly logicalFailureUpperDenominator: number;
    }
  >;
  readonly budget: {
    readonly maxPhysicalQubits: number;
    readonly maxPhysicalTwoQubitGates: number;
    readonly maxQecCycles: number;
    readonly maxLogicalFailureNumerator: number;
    readonly maxLogicalFailureDenominator: number;
  };
  readonly maxErrorIntegerBits: number;
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
const key = (a: CnotArc) => a.control + ':' + a.target;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
export function evaluateDirectedCnotResourceSchedule(r: DirectedCnotResourceScheduleRequest) {
  const {
    contextId,
    witnessRequest,
    layers,
    physicalQubitsPerWire,
    arcResources,
    budget,
    maxErrorIntegerBits,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(physicalQubitsPerWire) ||
    physicalQubitsPerWire.length !== witnessRequest.qubits ||
    !Array.from(physicalQubitsPerWire).every(pos) ||
    !isArray(arcResources) ||
    !pos(maxErrorIntegerBits) ||
    maxErrorIntegerBits > 4096 ||
    !nonneg(budget.maxPhysicalQubits) ||
    !nonneg(budget.maxPhysicalTwoQubitGates) ||
    !nonneg(budget.maxQecCycles) ||
    !nonneg(budget.maxLogicalFailureNumerator) ||
    !pos(budget.maxLogicalFailureDenominator) ||
    budget.maxLogicalFailureNumerator > budget.maxLogicalFailureDenominator
  )
    throw new RangeError('Invalid bounded directed resource model');
  const witness = verifyDirectedCnotHeuristicWitness(witnessRequest, layers);
  if (!witness.valid)
    throw new RangeError('Resource schedule requires a valid target transformation witness');
  const allowed = new Set(witnessRequest.allowedArcs.map(key));
  const resources = new Map<string, DirectedCnotResourceScheduleRequest['arcResources'][number]>();
  for (const a of arcResources) {
    const raw: unknown = a;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !allowed.has(key(a)) ||
      resources.has(key(a)) ||
      !pos(a.qecCycles) ||
      !nonneg(a.physicalTwoQubitGates) ||
      !nonneg(a.logicalFailureUpperNumerator) ||
      !pos(a.logicalFailureUpperDenominator) ||
      a.logicalFailureUpperNumerator > a.logicalFailureUpperDenominator
    )
      throw new RangeError('Invalid or duplicate declared CNOT arc resource');
    resources.set(key(a), { ...a });
  }
  const check = (x: bigint) => {
    if (x.toString(2).length > maxErrorIntegerBits)
      throw new RangeError('CNOT error integer budget exceeded');
    return x;
  };
  const n = witnessRequest.qubits,
    last = Array<bigint>(n).fill(0n);
  const events: Array<{
    index: number;
    logicalLayer: number;
    control: number;
    target: number;
    start: bigint;
    end: bigint;
  }> = [];
  let barrier = 0n,
    physicalGates = 0n,
    errorNum = 0n,
    errorDen = 1n;
  const physicalQubits = physicalQubitsPerWire.reduce((s, v) => s + BigInt(v), 0n);
  for (const [logicalLayer, layer] of layers.entries()) {
    let length = 0n;
    for (const a of layer) {
      const profile = resources.get(key(a));
      if (profile === undefined) throw new RangeError('Missing resource profile for a witness arc');
      const cycles = BigInt(profile.qecCycles),
        start = max(last[a.control]!, last[a.target]!),
        end = start + cycles;
      events.push({
        index: events.length,
        logicalLayer,
        control: a.control,
        target: a.target,
        start,
        end,
      });
      last[a.control] = last[a.target] = end;
      length = max(length, cycles);
      physicalGates += BigInt(profile.physicalTwoQubitGates);
      const p = BigInt(profile.logicalFailureUpperNumerator),
        q = BigInt(profile.logicalFailureUpperDenominator);
      const common = gcd(errorDen, q);
      errorNum = check(errorNum * (q / common) + p * (errorDen / common));
      errorDen = check((errorDen / common) * q);
      const reduce = gcd(errorNum, errorDen);
      if (reduce > 1n) {
        errorNum /= reduce;
        errorDen /= reduce;
      }
    }
    barrier += length;
  }
  const makespan = last.reduce(max, 0n);
  const chronological = events
    .slice()
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.index - b.index));
  // Replay chronological endpoints and verify shared-resource interval order.
  const ends = Array<bigint>(n).fill(0n);
  for (const e of chronological) {
    if (e.start < ends[e.control]! || e.start < ends[e.target]!)
      throw new Error('CNOT resource schedule overlap');
    ends[e.control] = ends[e.target] = e.end;
  }
  if (
    !verifyDirectedCnotHeuristicWitness(
      witnessRequest,
      chronological.map((e) => [{ control: e.control, target: e.target }]),
    ).valid
  )
    throw new Error('Timed CNOT transformation replay mismatch');
  const clipped = errorNum < errorDen ? errorNum : errorDen;
  const reasons: string[] = [];
  if (physicalQubits > BigInt(budget.maxPhysicalQubits)) reasons.push('physical-qubits');
  if (physicalGates > BigInt(budget.maxPhysicalTwoQubitGates)) reasons.push('physical-2Q-gates');
  if (makespan > BigInt(budget.maxQecCycles)) reasons.push('qec-cycles');
  if (
    clipped * BigInt(budget.maxLogicalFailureDenominator) >
    errorDen * BigInt(budget.maxLogicalFailureNumerator)
  )
    reasons.push('logical-failure-union-bound');
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          logicalDigest: witness.contextDigest,
          layers,
          physicalQubitsPerWire,
          arcResources: [...resources.values()].sort(
            (a, b) => a.control - b.control || a.target - b.target,
          ),
        }),
      )
      .digest('hex'),
    logicalWitnessDigest: witness.contextDigest,
    eligible: reasons.length === 0,
    reasons,
    logicalQubits: n,
    logicalCnotCount: witness.cnotCount,
    physicalQubits: physicalQubits.toString(),
    physicalTwoQubitGates: physicalGates.toString(),
    barrierCycles: barrier.toString(),
    asapCycles: makespan.toString(),
    physicalQubitCycles: (physicalQubits * makespan).toString(),
    fixedSharedWireOrderOptimal: true as const,
    unionFailureUpper: { numerator: clipped.toString(), denominator: errorDen.toString() },
    events: events.map((e) => ({ ...e, start: e.start.toString(), end: e.end.toString() })),
  };
}
