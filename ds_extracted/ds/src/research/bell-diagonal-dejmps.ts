import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
/** Bell labels [00,01,10,11] mean (I⊗X^x Z^z)|Phi+>, not a paper-specific
 * A/B/C/D ordering. Ideal bilateral Rx(+pi/2,-pi/2), bilateral CNOT,
 * retain equal target Z outcomes. Exact declared-state reference. */
export interface BellDiagonalProbability {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
type Distribution = readonly [
  BellDiagonalProbability,
  BellDiagonalProbability,
  BellDiagonalProbability,
  BellDiagonalProbability,
];
type Joint = readonly [Distribution, Distribution, Distribution, Distribution];
export interface BellDiagonalDejmpsRequest {
  readonly inputs:
    | {
        readonly independence: 'independent';
        readonly control: Distribution;
        readonly target: Distribution;
      }
    | { readonly independence: 'declared-joint'; readonly joint: Joint };
  readonly maxIntegerBits: number;
}
export interface StagedBellDejmpsRequest {
  readonly independence: 'independent-initial-pairs-and-memory-channels';
  readonly service: Distribution;
  readonly backgroundA: Distribution;
  readonly backgroundB: Distribution;
  /** Visibility retention during the whole background and queue interval,
   * and between successful background purification and final extraction. */
  readonly serviceRetention: BellDiagonalProbability;
  readonly backgroundResultRetention: BellDiagonalProbability;
  readonly maxIntegerBits: number;
}
type Mass = ExactProbability[];
function algebra(bits: number) {
  if (!Number.isSafeInteger(bits) || bits < 1 || bits > 65536)
    throw new RangeError('Invalid Bell probability bit budget');
  const zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits),
    quarter = exactProbability(1n, 4n, bits);
  const parse = (x: BellDiagonalProbability) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
  const mul = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  const sub = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.q - b.p * a.q, a.q * b.q, bits);
  function validate(xs: readonly BellDiagonalProbability[], n: number): Mass {
    if (xs.length !== n) throw new RangeError('Invalid Bell probability population');
    const v = Array.from(xs, parse),
      sum = v.reduce(add, zero);
    if (sum.p !== sum.q) throw new RangeError('Unnormalized Bell probability population');
    return v;
  }
  function kernel(joint: readonly ExactProbability[]) {
    const out = Array<ExactProbability>(4).fill(zero);
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 4; b++) {
        const xa = (a >> 1) ^ (a & 1),
          xb = (b >> 1) ^ (b & 1);
        if (xa !== xb) continue;
        const index = (xa << 1) | ((a & 1) ^ (b & 1));
        out[index] = add(out[index]!, joint[4 * a + b]!);
      }
    const success = out.reduce(add, zero);
    const posterior =
      success.p === 0n ? null : out.map((v) => conditionalExactProbability(v, success, bits)!);
    return { success, posterior, unconditional: out };
  }
  const product = (a: Mass, b: Mass) => a.flatMap((x) => b.map((y) => mul(x, y)));
  const retain = (distribution: Mass, visibility: ExactProbability) =>
    distribution.map((v) => add(mul(v, visibility), mul(quarter, sub(one, visibility))));
  const serialize = (values: Mass | null) => values?.map(serializeExactProbability) ?? null;
  return { zero, parse, validate, kernel, product, retain, serialize, mul, sub, one };
}
export function evaluateBellDiagonalDejmps(r: BellDiagonalDejmpsRequest) {
  const a = algebra(r.maxIntegerBits),
    input = r.inputs;
  let joint: Mass;
  if (input.independence === 'independent')
    joint = a.product(a.validate(input.control, 4), a.validate(input.target, 4));
  else {
    const tag: unknown = input.independence,
      raw: unknown = input.joint;
    if (
      tag !== 'declared-joint' ||
      !Array.isArray(raw) ||
      raw.length !== 4 ||
      raw.some((row: unknown) => !Array.isArray(row) || row.length !== 4)
    )
      throw new RangeError('Invalid declared Bell-diagonal joint');
    joint = a.validate(input.joint.flat(), 16);
  }
  const result = a.kernel(joint);
  return {
    successProbability: serializeExactProbability(result.success),
    conditionalOutput: a.serialize(result.posterior),
    unconditionalRetainedBellMass: a.serialize(result.unconditional),
    scope: 'declared-ideal-bell-diagonal-dejmps' as const,
  };
}
/** Staged-background ideal reference: background failure preserves aged G;
 * background success yields B* then a separate final-stage attempt. Memory
 * visibility factors are declared contractions, not fitted from a device. */
export function evaluateStagedBellDejmps(r: StagedBellDejmpsRequest) {
  const independence: unknown = r.independence;
  if (independence !== 'independent-initial-pairs-and-memory-channels')
    throw new RangeError('Explicit independent staged pair model required');
  const a = algebra(r.maxIntegerBits),
    g = a.validate(r.service, 4),
    b0 = a.validate(r.backgroundA, 4),
    b1 = a.validate(r.backgroundB, 4);
  const agedService = a.retain(g, a.parse(r.serviceRetention)),
    retention = a.parse(r.backgroundResultRetention);
  const background = a.kernel(a.product(b0, b1));
  const star = background.posterior === null ? null : a.retain(background.posterior, retention);
  const final = star === null ? null : a.kernel(a.product(agedService, star));
  const joint = final === null ? a.zero : a.mul(background.success, final.success);
  return {
    backgroundSuccess: serializeExactProbability(background.success),
    backgroundFailure: serializeExactProbability(a.sub(a.one, background.success)),
    serviceOnBackgroundFailure: a.serialize(agedService),
    agedStarConditional: a.serialize(star),
    finalSuccessGivenBackground: final === null ? null : serializeExactProbability(final.success),
    jointFinalSuccess: serializeExactProbability(joint),
    finalConditionalOutput: a.serialize(final?.posterior ?? null),
    scope: 'declared-ideal-independent-staged-bell-diagonal-model' as const,
  };
}
