import {
  compileSymbolicFtVectorPipeline,
  type SymbolicFtVectorPipelineRequest,
} from './symbolic-ft-vector-pipeline.js';
export interface SymbolicFtVectorStrideSelectionRequest {
  readonly template: Omit<SymbolicFtVectorPipelineRequest, 'microcyclesPerFrameCycle'>;
  readonly minimumStride: number;
  readonly maximumStride: number;
  readonly maxAttempts: number;
}
type Compilation = ReturnType<typeof compileSymbolicFtVectorPipeline>;
/** Exhaust a declared ordered stride window of the existing deterministic
 * six-slot lowering, not the global space of alternative circuit compilers. */
export function selectSymbolicFtVectorStride(input: SymbolicFtVectorStrideSelectionRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.minimumStride, 6, 1000000) ||
    !safe(r.maximumStride, r.minimumStride, 1000000) ||
    !safe(r.maxAttempts, 1, 4096) ||
    r.template.frame.operations.length * r.maxAttempts > 2000000
  )
    throw new RangeError('Invalid bounded symbolic vector stride selection');
  const scope =
    'minimum-admitted-stride-of-declared-deterministic-vector-template-not-global-compilation-optimum' as const;
  const checked: Array<{
    stride: number;
    status: Compilation['vector']['status'];
    meetsDeclaredCapacity: boolean;
    sourceDigest: string;
  }> = [];
  for (let stride = r.minimumStride; stride <= r.maximumStride; stride++) {
    if (checked.length === r.maxAttempts)
      return { status: 'attempt-budget-exhausted' as const, scope, checked, certificate: null };
    let compile: Compilation;
    try {
      compile = compileSymbolicFtVectorPipeline({
        ...r.template,
        microcyclesPerFrameCycle: stride,
      });
    } catch (error) {
      if (
        error instanceof RangeError &&
        /parity (?:work|construction) budget exceeded|node budget exceeded/.test(error.message)
      )
        return {
          status: 'compilation-budget-exhausted' as const,
          scope,
          checked,
          certificate: null,
        };
      throw error;
    }
    checked.push({
      stride,
      status: compile.vector.status,
      meetsDeclaredCapacity: compile.vector.meetsDeclaredCapacity,
      sourceDigest: compile.vector.sourceDigest,
    });
    if (compile.vector.status === 'lowered' && compile.vector.meetsDeclaredCapacity)
      return {
        status: 'certified-minimum-admitted-stride' as const,
        scope,
        checked,
        certificate: { selectedStride: stride, compilation: compile },
      };
  }
  return {
    status: 'no-admitted-stride-in-declared-window' as const,
    scope,
    checked,
    certificate: null,
  };
}
