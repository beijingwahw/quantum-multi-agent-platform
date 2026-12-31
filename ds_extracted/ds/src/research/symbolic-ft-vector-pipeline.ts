import {
  compileSymbolicPauliFrame,
  type AffineParity,
  type SymbolicPauliFrameRequest,
} from './symbolic-pauli-frame.js';
import {
  lowerFtVectorIsaWithAffineFeedforward,
  type FtVectorAffineOperation,
  type FtVectorAffineRequest,
} from './ft-vector-isa-lowering.js';
export interface SymbolicFtVectorPipelineRequest extends Omit<
  FtVectorAffineRequest,
  'operations' | 'physicalQubits'
> {
  readonly frame: SymbolicPauliFrameRequest;
  readonly microcyclesPerFrameCycle: number;
}
/** Compile a restricted symbolic Clifford+T frame program into the verified
 * fixed-cycle vector ledger. Explicit six-slot microcycle template; no
 * automatic device instruction or timing calibration. Arbitrary external
 * bit producers and native CCZ are unsupported, so fail closed on them.
 */
export function compileSymbolicFtVectorPipeline(r: SymbolicFtVectorPipelineRequest) {
  const { frame, microcyclesPerFrameCycle: stride, ...controller } = r;
  if (
    !Number.isSafeInteger(stride) ||
    stride < 6 ||
    stride > 1000000 ||
    frame.externalBits.length !== 0 ||
    frame.operations.some(
      (op) =>
        (op.kind === 'measure' && op.latency < 1) || (op.kind === 'gate' && op.gate === 'ccz'),
    )
  )
    throw new RangeError('Unsupported symbolic vector pipeline template');
  const semantic = compileSymbolicPauliFrame(frame);
  const raw = new Map(semantic.measurements.map((m, i) => [m.rawBit, i]));
  const condition = (p: AffineParity, value: 0 | 1) => {
    const bits = p.bits.map((id) => {
      const b = raw.get(id);
      if (b === undefined) throw new Error('Missing physical frame measurement producer');
      return 'b:' + b;
    });
    return { expression: { constant: p.constant, bits }, value };
  };
  const flush = new Map<string, typeof semantic.physicalCorrections>();
  for (const correction of semantic.physicalCorrections) {
    const list = flush.get(correction.beforeOperation) ?? [];
    list.push(correction);
    flush.set(correction.beforeOperation, list);
  }
  const gates = new Map(semantic.gates.map((x) => [x.operation, x]));
  const operations: FtVectorAffineOperation[] = [];
  const sourceMap: Array<{ sourceOperation: string; vectorOperationIds: string[] }> = [];
  for (const [i, op] of frame.operations.entries()) {
    if (op.kind === 'correction') continue;
    const start = op.cycle * stride;
    const emitted: string[] = [];
    function emit(
      offset: number,
      opcode: FtVectorAffineOperation['opcode'],
      qubits: readonly number[],
      extra: Pick<FtVectorAffineOperation, 'affineCondition' | 'measurementBit'> = {},
    ) {
      const id = 'frame:' + i + ':' + emitted.length;
      operations.push({ id, cycle: start + offset, opcode, qubits, ...extra });
      emitted.push(id);
    }
    for (const c of flush.get(op.id) ?? []) {
      const affineCondition = condition(c.parity, 1);
      if (c.pauli === 'X' || c.pauli === 'Y') emit(0, 'x', [c.qubit], { affineCondition });
      if (c.pauli === 'Z' || c.pauli === 'Y') emit(1, 'z', [c.qubit], { affineCondition });
    }
    if (op.kind === 'gate') {
      const gate = gates.get(op.id);
      if (gate === undefined) throw new Error('Missing symbolic gate ledger');
      const extra =
        gate.resolvedCondition === undefined
          ? {}
          : {
              affineCondition: condition(
                gate.resolvedCondition.expression,
                gate.resolvedCondition.value,
              ),
            };
      if (gate.gate === 'ccz') throw new Error('Unlowerable native CCZ');
      if (gate.gate === 'y') {
        emit(2, 'x', gate.qubits, extra);
        emit(3, 'z', gate.qubits, extra);
      } else emit(3, gate.gate, gate.qubits, extra);
    } else if (op.kind === 'measure') {
      if (op.basis === 'Y') emit(2, 'sdg', [op.qubit]);
      if (op.basis !== 'Z') emit(3, 'h', [op.qubit]);
      emit(4, 'measure', [op.qubit], { measurementBit: raw.get(op.rawBit)! });
    } else emit(4, 'reset', [op.qubit]);
    sourceMap.push({ sourceOperation: op.id, vectorOperationIds: emitted });
  }
  const vector = lowerFtVectorIsaWithAffineFeedforward({
    ...controller,
    physicalQubits: frame.qubits,
    operations,
  });
  return {
    semantic,
    sourceMap,
    vector,
    logicalReadoutExpressions: semantic.measurements.map((m) => ({
      logicalBit: m.logicalBit,
      expression: condition(m.expression, 1).expression,
    })),
    deferredFinalFrames: semantic.finalFrames.map((f) => ({
      qubit: f.qubit,
      x: condition(f.x, 1).expression,
      z: condition(f.z, 1).expression,
    })),
    scope: 'declared-symbolic-frame-to-fixed-vector-microcycle-template' as const,
  };
}
