import { createHash } from 'node:crypto';
import { quadratizeCubicBoolean } from './cubic-boolean-quadratization.js';
import {
  quantizeCubicQuboProgramming,
  type CubicQuboProgrammingRequest,
} from './cubic-qubo-programming.js';
export interface CubicProgrammingOptimumRequest {
  readonly programming: CubicQuboProgrammingRequest;
  readonly maxAssignments: number;
  readonly maxWork: number;
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
/** Exact logical enumeration, justified by strict auxiliary validity after
 * rounding. Separately reports the sufficient uniform-distortion gap test
 * and actual programmed optimum set containment. */
export function certifyCubicProgrammingOptimum(input: CubicProgrammingOptimumRequest) {
  const r = structuredClone(input),
    model = quadratizeCubicBoolean(r.programming.reduction),
    program = quantizeCubicQuboProgramming(r.programming);
  if (
    !pos(r.maxAssignments) ||
    r.maxAssignments > 1048576 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000
  )
    throw new RangeError('Invalid exact cubic optimum proof budget');
  if (!program.admitted)
    throw new RangeError('Programming range or strict auxiliary validity not admitted');
  const n = model.logicalVariables;
  if (n > 20) throw new RangeError('Cubic optimum enumeration width exceeded');
  const size = 2 ** n,
    work =
      size *
      (model.originalNormalizedTerms.length +
        program.programmedTerms.length +
        model.auxiliaries.length +
        1) *
      2;
  if (size > r.maxAssignments || work > r.maxWork)
    throw new RangeError('Cubic optimum enumeration work exceeded');
  const terms = (a: ReadonlyArray<{ variables: readonly number[]; coefficient: string }>) =>
    a.map((t) => ({
      mask: t.variables.reduce((b, i) => b | (1n << BigInt(i)), 0n),
      value: BigInt(t.coefficient),
    }));
  const original = terms(model.originalNormalizedTerms),
    compiled = terms(program.programmedTerms);
  function value(ts: ReturnType<typeof terms>, bits: bigint) {
    let e = 0n;
    for (const t of ts) if ((bits & t.mask) === t.mask) e += t.value;
    return e;
  }
  const originalE: bigint[] = [],
    programmedE: bigint[] = [];
  let originalMinimum: bigint | null = null,
    nextDistinct: bigint | null = null,
    programmedMinimum: bigint | null = null;
  for (let x = 0; x < size; x++) {
    const bits = BigInt(x);
    let full = bits;
    for (const y of model.auxiliaries)
      if (y.pair.every((i) => (bits & (1n << BigInt(i))) !== 0n)) full |= 1n << BigInt(y.index);
    const o = value(original, bits),
      q = value(compiled, full);
    originalE.push(o);
    programmedE.push(q);
    if (originalMinimum === null || o < originalMinimum) {
      nextDistinct = originalMinimum;
      originalMinimum = o;
    } else if (o !== originalMinimum && (nextDistinct === null || o < nextDistinct))
      nextDistinct = o;
    if (programmedMinimum === null || q < programmedMinimum) programmedMinimum = q;
  }
  if (originalMinimum === null || programmedMinimum === null)
    throw new Error('Empty cubic optimum population');
  let originalCount = 0,
    programmedCount = 0,
    both = 0;
  for (let x = 0; x < size; x++) {
    const a = originalE[x] === originalMinimum,
      b = programmedE[x] === programmedMinimum;
    if (a) originalCount++;
    if (b) programmedCount++;
    if (a && b) both++;
  }
  const gap = nextDistinct === null ? null : nextDistinct - originalMinimum,
    bound = program.originalEnergyUnitResidualBound,
    sufficient = gap === null || gap * BigInt(bound.denominator) > 2n * BigInt(bound.numerator),
    containment = both === programmedCount;
  if (sufficient && !containment)
    throw new Error('Uniform distortion gap certificate contradicts exact census');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    originalObjectiveDigest: model.originalObjectiveDigest,
    programmingDigest: program.contextDigest,
    assignments: size,
    work,
    originalMinimum: originalMinimum.toString(),
    programmedMinimumWithOffsetNumerator: (
      programmedMinimum * BigInt(program.exactUnprogrammedConstant.denominator) +
      BigInt(program.exactUnprogrammedConstant.numerator)
    ).toString(),
    programmedMinimumWithOffsetDenominator: program.exactUnprogrammedConstant.denominator,
    originalOptimumCount: originalCount,
    programmedOptimumCount: programmedCount,
    commonOptimumCount: both,
    originalDistinctGap: gap?.toString() ?? null,
    gapEnvelopeProvesContainment: sufficient,
    exactCensusProvesContainment: containment,
    scope: 'exact-declared-programming-logical-optimum-containment' as const,
    hardwareExecutionProved: false as const,
  };
}
