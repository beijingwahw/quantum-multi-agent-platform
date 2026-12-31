import {
  verifyTypedFtLogicalIr,
  type TypedFtLogicalOperation,
  type FtLogicalCodeType,
} from './typed-ft-logical-ir.js';
type Untimed<T> = T extends unknown ? Omit<T, 'cycle'> : never;
export type UntimedFtLogicalOperation = Untimed<TypedFtLogicalOperation>;
export interface TypedFtSchedulingRequest {
  readonly codes: readonly FtLogicalCodeType[];
  readonly operations: readonly UntimedFtLogicalOperation[];
  readonly returnedLogicalValues: readonly string[];
  readonly maxSerialStates: number;
  readonly maxPhysicalQubits?: number;
}
const int = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
/** Compare critical-path earliest scheduling with an exact bounded serial
 * topological-order peak-space search for the typed FT resource IR.
 * This does not solve the general parallel time–space optimization problem.
 */
export function scheduleTypedFtLogicalIr(r: TypedFtSchedulingRequest) {
  const n = r.operations.length;
  if (
    !int(n, 1, 20) ||
    !int(r.maxSerialStates, 1, 200_000) ||
    (r.maxPhysicalQubits !== undefined && !int(r.maxPhysicalQubits, 0, 1_000_000_000_000))
  )
    throw new RangeError('Invalid bounded typed FT scheduling request');
  // A serial listing verifies all types, aliases and SSA obligations before
  // relying on its resource semantics for alternate orderings.
  const run = (operations: readonly TypedFtLogicalOperation[]) =>
    verifyTypedFtLogicalIr({ ...r, operations });
  function serial(order: readonly number[]): TypedFtLogicalOperation[] {
    let cycle = 0;
    return order.map((i) => {
      const op = r.operations[i]!,
        timed = { ...op, cycle };
      cycle += op.duration;
      return timed;
    });
  }
  const baselineOrder = Array.from({ length: n }, (_, i) => i);
  const baseline = serial(baselineOrder),
    baselineReport = run(baseline);
  const code = new Map(r.codes.map((c) => [c.id, c]));
  const values = new Map<string, { producer: number; qubits: number }>();
  interface OpModel {
    readonly dependencies: number;
    readonly delta: number;
    readonly duringExtra: number;
    readonly lower: number;
  }
  const models: OpModel[] = [];
  for (const [i, op] of r.operations.entries()) {
    let dependencies = 0,
      delta = 0,
      duringExtra = 0,
      required = 0;
    const input = (id: string) => {
      const v = values.get(id);
      if (v === undefined) throw new Error('Typed FT scheduler operand invariant');
      dependencies |= 1 << v.producer;
      required += v.qubits;
      return v.qubits;
    };
    const output = (id: string, qubits: number) => {
      values.set(id, { producer: i, qubits });
    };
    const transfer = (from: string, to: string) => {
      const q = input(from);
      output(to, q);
      return q;
    };
    switch (op.kind) {
      case 'init': {
        const q = code.get(op.codeId)!.physicalBlockQubits;
        output(op.output, q);
        duringExtra = q;
        delta = q;
        break;
      }
      case 'clifford1':
        transfer(op.input, op.output);
        if (op.conditionBit !== undefined) input(op.conditionBit);
        break;
      case 'clifford2':
        op.inputs.forEach((id, j) => {
          transfer(id, op.outputs[j]!);
        });
        break;
      case 'prepare-magic':
        output(op.output, op.resourceQubits);
        duringExtra = op.resourceQubits + (op.workspaceQubits ?? 0);
        delta = op.resourceQubits;
        break;
      case 'distill-15-to-1': {
        const consumed = op.inputs.reduce((sum, id) => sum + input(id), 0);
        output(op.output, op.outputQubits);
        delta = op.outputQubits - consumed;
        duringExtra = op.workspaceQubits;
        break;
      }
      case 'inject-t':
        transfer(op.input, op.output);
        delta = -input(op.magicInput);
        break;
      case 'inject-ccz':
        op.inputs.forEach((id, j) => {
          transfer(id, op.outputs[j]!);
        });
        delta = -input(op.magicInput);
        break;
      case 'extract-syndrome': {
        transfer(op.input, op.output);
        output(op.syndrome, 0);
        // Resolve ECC by the validated SSA lineage. Capture logical type
        // separately below; no inference from physical block size.
        duringExtra = 0;
        break;
      }
      case 'correct':
        transfer(op.input, op.output);
        input(op.syndrome);
        break;
      case 'defer-correction':
        transfer(op.input, op.output);
        input(op.syndrome);
        output(op.frame, 0);
        break;
      case 'apply-frame':
        transfer(op.input, op.output);
        input(op.frame);
        break;
      case 'measure':
        delta = -input(op.input);
        output(op.outputBit, 0);
        break;
      case 'dealloc':
        delta = -input(op.input);
        break;
    }
    models.push({
      dependencies,
      delta,
      duringExtra,
      lower: Math.max(required + duringExtra, required + delta),
    });
  }
  // Propagate ECC identities on logical lineage SSA outputs for syndrome workspace;
  // code family/distance is never inferred from an equal block footprint.
  const ecc = new Map<string, FtLogicalCodeType>();
  for (const [i, op] of r.operations.entries()) {
    const preserve = (from: string, to: string) => {
      const c = ecc.get(from)!;
      ecc.set(to, c);
      return c;
    };
    switch (op.kind) {
      case 'init':
        ecc.set(op.output, code.get(op.codeId)!);
        break;
      case 'clifford1':
      case 'inject-t':
      case 'correct':
      case 'defer-correction':
      case 'apply-frame':
        preserve(op.input, op.output);
        break;
      case 'clifford2':
      case 'inject-ccz':
        op.inputs.forEach((id, j) => {
          preserve(id, op.outputs[j]!);
        });
        break;
      case 'extract-syndrome': {
        const c = preserve(op.input, op.output),
          old = models[i]!;
        models[i] = {
          ...old,
          duringExtra: c.temporarySyndromeQubits,
          lower: old.lower + c.temporarySyndromeQubits,
        };
        break;
      }
      default:
        break;
    }
  }
  const ends: number[] = [],
    earliest = r.operations.map((op, i) => {
      const deps = models[i]!.dependencies;
      let cycle = 0;
      for (let j = 0; j < i; j++) if ((deps & (1 << j)) !== 0) cycle = Math.max(cycle, ends[j]!);
      ends.push(cycle + op.duration);
      return { ...op, cycle };
    });
  const earliestReport = run(earliest);
  const peakLower = Math.max(...models.map((m) => m.lower));
  interface State {
    readonly live: number;
    readonly peak: number;
    readonly path: readonly number[];
  }
  let next = new Map<number, State>([[0, { live: 0, peak: 0, path: [] }]]);
  let bestPeak = baselineReport.peakPhysicalQubits,
    bestOrder: readonly number[] = baselineOrder,
    visited = 1,
    exhausted = false;
  const stop = () => exhausted;
  for (let depth = 0; depth < n && !stop(); depth++) {
    const layer = new Map<number, State>();
    for (const [mask, state] of next) {
      for (let i = 0; i < n; i++) {
        const bit = 1 << i,
          op = models[i]!;
        if ((mask & bit) !== 0 || (op.dependencies & mask) !== op.dependencies) continue;
        const live = state.live + op.delta,
          peak = Math.max(state.peak, state.live + op.duringExtra, live);
        if (peak >= bestPeak) continue;
        const candidateMask = mask | bit,
          path = [...state.path, i];
        if (depth === n - 1) {
          bestPeak = peak;
          bestOrder = path;
          continue;
        }
        const previous = layer.get(candidateMask);
        if (previous !== undefined && previous.live !== live)
          throw new Error('Typed FT subset resource invariant');
        if (previous !== undefined && previous.peak <= peak) continue;
        if (previous === undefined) {
          if (visited >= r.maxSerialStates) {
            exhausted = true;
            break;
          }
          visited++;
        }
        layer.set(candidateMask, { live, peak, path });
      }
      if (stop()) break;
    }
    next = layer;
  }
  const bestSerial = serial(bestOrder),
    serialReport = run(bestSerial);
  if (serialReport.peakPhysicalQubits !== bestPeak || peakLower > bestPeak)
    throw new Error('Typed FT serial resource replay invariant');
  const cap = r.maxPhysicalQubits ?? Infinity;
  const choices = [
    { kind: 'earliest' as const, operations: earliest, report: earliestReport },
    { kind: 'serial' as const, operations: bestSerial, report: serialReport },
  ];
  const selected =
    choices
      .filter((c) => c.report.peakPhysicalQubits <= cap)
      .sort(
        (a, b) =>
          a.report.makespan - b.report.makespan ||
          a.report.peakPhysicalQubits - b.report.peakPhysicalQubits,
      )[0] ?? null;
  return {
    criticalPathCycles: earliestReport.makespan,
    peakResourceLower: peakLower,
    earliest: choices[0]!,
    serial: {
      ...choices[1]!,
      status: exhausted ? ('bounded' as const) : ('optimal-serial-peak' as const),
      visited,
    },
    selected,
    capBelowNecessaryPeak: cap < peakLower,
    scope: 'precedence-critical-path-and-bounded-serial-space-optimization' as const,
  };
}
