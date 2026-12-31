import { createHash } from 'node:crypto';
import {
  evaluateEventScheduleGap,
  scheduleEventDrivenOperations,
  type EventDrivenOperation,
  type EventDrivenSchedule,
} from './event-driven-scheduling.js';
import { solveExactEventSchedule } from './exact-event-scheduling.js';

export interface CnotGate {
  readonly control: number;
  readonly target: number;
}
export interface FixedCnotCircuit {
  readonly numQubits: number;
  readonly gates: readonly CnotGate[];
}
export interface CnotLayerCertificate {
  readonly sourceDigest: string;
  readonly linearTransformDigest: string;
  readonly layerDigest: string;
  readonly depth: number;
  readonly gateCount: number;
  readonly layers: ReadonlyArray<readonly number[]>;
  readonly scheduleProblemDigest: string;
}
export interface FixedCnotReschedulingReport {
  readonly certificate: CnotLayerCertificate;
  readonly initialGreedyDepth: number;
  readonly lowerBoundDepth: number;
  readonly status: 'proven-optimal-fixed-exchange' | 'feasible-gap';
  readonly exploredNodes: number;
  readonly absoluteGap: number;
}
const isArray = (value: unknown): boolean => Array.isArray(value);
function isDense(value: readonly unknown[]): boolean {
  for (let i = 0; i < value.length; i++) if (!Object.hasOwn(value, i)) return false;
  return true;
}
const gateId = (i: number) => 'cnot-' + i;
function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function validate(circuit: FixedCnotCircuit): void {
  if (
    !Number.isSafeInteger(circuit.numQubits) ||
    circuit.numQubits < 1 ||
    circuit.numQubits > 256 ||
    !isArray(circuit.gates) ||
    circuit.gates.length > 256 ||
    !isDense(circuit.gates)
  )
    throw new RangeError('Invalid bounded CNOT circuit dimensions');
  for (const g of circuit.gates) {
    if (
      !Number.isSafeInteger(g.control) ||
      !Number.isSafeInteger(g.target) ||
      g.control < 0 ||
      g.target < 0 ||
      g.control >= circuit.numQubits ||
      g.target >= circuit.numQubits ||
      g.control === g.target
    )
      throw new RangeError('Invalid CNOT endpoints');
  }
}
function precedes(a: CnotGate, b: CnotGate): boolean {
  return a.target === b.control || a.control === b.target;
}
/** arXiv:2612.40562v1 Appendix B Eq. 12–16. All gates remain; noncommuting
 * pairs preserve relative order, even when separated by commuting gates.
 * Same-control or same-target gates may exchange but share a unit resource. */
export function fixedCnotOperations(circuit: FixedCnotCircuit): EventDrivenOperation[] {
  validate(circuit);
  return circuit.gates.map((gate, i) => ({
    id: gateId(i),
    durationCycles: 1,
    resources: ['q' + gate.control, 'q' + gate.target],
    dependencies: circuit.gates
      .slice(0, i)
      .flatMap((prior, j) => (precedes(prior, gate) ? [gateId(j)] : [])),
  }));
}
function replay(circuit: FixedCnotCircuit, order: readonly number[]): string[] {
  const rows = Array.from({ length: circuit.numQubits }, (_, q) => 1n << BigInt(q));
  for (const i of order) {
    const g = circuit.gates[i]!;
    rows[g.target] = rows[g.target]! ^ rows[g.control]!;
  }
  return rows.map((r) => r.toString(16));
}
/** Every occurrence is identified by original index. Verify logical layer
 * exclusivity, noncommuting precedence and the entire exact GF(2) map, not
 * just length or counts. Equality is logical CNOT-unitary equality (no phase). */
export function verifyFixedCnotLayers(
  circuit: FixedCnotCircuit,
  layers: ReadonlyArray<readonly number[]>,
): CnotLayerCertificate {
  const operations = fixedCnotOperations(circuit);
  if (!isArray(layers) || layers.length > circuit.gates.length || !isDense(layers))
    throw new RangeError('Invalid CNOT layer count');
  const seen = new Set<number>(),
    schedule: EventDrivenSchedule = {
      makespanCycles: layers.length,
      scheduled: layers.flatMap((layer, depth) => {
        if (!isArray(layer) || layer.length === 0 || !isDense(layer))
          throw new RangeError('Empty or invalid CNOT layer');
        return layer.map((i: number) => {
          if (!Number.isSafeInteger(i) || i < 0 || i >= circuit.gates.length || seen.has(i))
            throw new RangeError('Invalid or duplicate CNOT occurrence');
          seen.add(i);
          return {
            id: gateId(i),
            startCycle: depth,
            endCycle: depth + 1,
            resources: [...operations[i]!.resources],
          };
        });
      }),
    };
  const evidence = evaluateEventScheduleGap(operations, schedule);
  const expected = replay(
      circuit,
      circuit.gates.map((_, i) => i),
    ),
    actual = replay(circuit, layers.flat());
  if (expected.some((row, i) => row !== actual[i]))
    throw new Error('CNOT exact linear transform mismatch');
  const normalizedLayers = layers.map((layer) => [...layer].sort((a, b) => a - b));
  const sourceDigest = hash({
    numQubits: circuit.numQubits,
    gates: circuit.gates.map((g) => [g.control, g.target]),
  });
  return {
    sourceDigest,
    linearTransformDigest: hash({ numQubits: circuit.numQubits, rows: expected }),
    layerDigest: hash({ sourceDigest, layers: normalizedLayers }),
    depth: layers.length,
    gateCount: circuit.gates.length,
    layers: normalizedLayers,
    scheduleProblemDigest: evidence.problemDigest,
  };
}
/** Resource scheduling only: no topology routing, hardware durations, gate
 * synthesis or global minimum over all equivalent matrices is implied. */
export function rescheduleFixedCnotCircuit(
  circuit: FixedCnotCircuit,
  maxExactNodes = 0,
): FixedCnotReschedulingReport {
  validate(circuit);
  if (
    !Number.isSafeInteger(maxExactNodes) ||
    maxExactNodes < 0 ||
    maxExactNodes > 100000 ||
    (maxExactNodes > 0 && circuit.gates.length > 12)
  )
    throw new RangeError('Invalid CNOT exact search budget');
  const operations = fixedCnotOperations(circuit),
    greedy = scheduleEventDrivenOperations(operations);
  const exact =
    maxExactNodes === 0 ? null : solveExactEventSchedule({ operations, maxNodes: maxExactNodes });
  const selected = exact?.schedule ?? greedy;
  const evidence = evaluateEventScheduleGap(operations, selected);
  const layers = Array.from({ length: selected.makespanCycles }, () => [] as number[]);
  for (const op of selected.scheduled)
    layers[op.startCycle]!.push(Number(op.id.slice('cnot-'.length)));
  const certificate = verifyFixedCnotLayers(circuit, layers);
  if (certificate.scheduleProblemDigest !== evidence.problemDigest)
    throw new Error('CNOT schedule identity mismatch');
  const lowerBoundDepth = Number(exact?.lowerBoundCycles ?? evidence.lowerBoundCycles);
  const absoluteGap = certificate.depth - lowerBoundDepth;
  return {
    certificate,
    initialGreedyDepth: greedy.makespanCycles,
    lowerBoundDepth,
    status: absoluteGap === 0 ? 'proven-optimal-fixed-exchange' : 'feasible-gap',
    exploredNodes: exact?.exploredNodes ?? 0,
    absoluteGap,
  };
}
