/** Six-call closed multiplexed-Z construction, arXiv:2612.47042v1
 * Lemma D.7. Exact integer multiples of pi, full phase and target-bit
 * replay on all computational branches, with native simultaneity explicit. */
import { oddParity } from './binary-linear.js';
type Pair = readonly [string, string];
export type MultiplexedZStep =
  | { readonly kind: 'local-z'; readonly numerator: string }
  | {
      readonly kind: 'parallel-target-zz';
      readonly angleNumerators: Pair;
      readonly controls: readonly [0, 1];
    }
  | { readonly kind: 'parity-controlled-x'; readonly controlMask: number };
export interface ThreeControlMultiplexedZRequest {
  readonly angleNumerators: readonly number[];
  readonly denominator: number;
  readonly independentlyTunableTargetZz: boolean;
}
const chi = (mask: number, x: number) => (oddParity(BigInt(mask & x)) ? -1n : 1n);
export function compileThreeControlMultiplexedZ(r: ThreeControlMultiplexedZRequest) {
  if (
    r.angleNumerators.length !== 8 ||
    !Array.from(r.angleNumerators).every(Number.isSafeInteger) ||
    !Number.isSafeInteger(r.denominator) ||
    r.denominator < 1 ||
    typeof r.independentlyTunableTargetZz !== 'boolean'
  )
    throw new RangeError('Expected eight bounded multiplexed angle numerators');
  const beta = Array.from({ length: 8 }, (_, mask) =>
    r.angleNumerators.reduce((sum, a, x) => sum + BigInt(a) * chi(mask, x), 0n),
  );
  // denominator=8d for each Walsh coefficient; control bits A=1,B=2,C=4.
  const local = (m: number): MultiplexedZStep => ({
    kind: 'local-z',
    numerator: beta[m]!.toString(),
  });
  const pair = (s: number): MultiplexedZStep => ({
    kind: 'parallel-target-zz',
    controls: [0, 1],
    angleNumerators: [beta[s ^ 1]!.toString(), beta[s ^ 2]!.toString()],
  });
  const flip = (mask: number): MultiplexedZStep => ({
    kind: 'parity-controlled-x',
    controlMask: mask,
  });
  const steps: MultiplexedZStep[] = [
    local(0),
    pair(0),
    flip(4),
    local(4),
    flip(3),
    local(7),
    pair(7),
    flip(4),
    local(3),
    flip(3),
  ];
  const den = 8n * BigInt(r.denominator);
  for (let x = 0; x < 8; x++)
    for (let initial = 0; initial < 2; initial++) {
      let bit = initial,
        phase = 0n;
      for (const step of steps) {
        const z = bit === 0 ? 1n : -1n;
        if (step.kind === 'local-z') phase += BigInt(step.numerator) * z;
        else if (step.kind === 'parallel-target-zz')
          phase +=
            z *
            (BigInt(step.angleNumerators[0]) * chi(1, x) +
              BigInt(step.angleNumerators[1]) * chi(2, x));
        else if (chi(step.controlMask, x) === -1n) bit ^= 1;
      }
      if (
        bit !== initial ||
        phase !== 8n * BigInt(r.angleNumerators[x]!) * (initial === 0 ? 1n : -1n)
      )
        throw new Error('Multiplexed Z closed phase replay failed');
    }
  return {
    denominator: den.toString(),
    walshNumerators: beta.map((x) => x.toString()),
    steps,
    verifiedBranches: 16,
    reservedNativeParallelCalls: r.independentlyTunableTargetZz ? 6 : null,
    serialTargetPairCallsInSameConstruction: 10,
    scope:
      'exact-high-level-parity-controlled-X-and-ZZ-template-not-native-pulse-implementation' as const,
  };
}

/** Exact construction count from CZZD Lemma D.7 and Theorem 3. A "call"
 * refers to the paper's native three-qubit parallel ZZ primitive, not a
 * two-qubit gate count or a scheduling depth. Phase correction is charged. */
export function czzdRecursiveNativeCallBound(qubits: number) {
  if (!Number.isSafeInteger(qubits) || qubits < 3 || qubits > 128)
    throw new RangeError('CZZD recursive count requires 3–128 qubits');
  function c(b: number): bigint {
    const small = [6n, 11n, 20n, 39n, 76n];
    if (b <= 7) return small[b - 3]!;
    let h = 7;
    while (2 * h + 1 <= b) h = 2 * h + 1;
    const ch = h === 7 ? 76n : (1n << BigInt(h - 1)) + (1n << BigInt(h)) / BigInt(h + 1);
    return ch * (1n << BigInt(b - h));
  }
  let t = 8n;
  for (let b = 3; b < qubits; b++) t = 4n * t + 3n * c(b) - (b <= 5 ? 2n : 0n);
  const g = qubits >= 9 ? 4n * ((BigInt(qubits) * BigInt(qubits - 1) + 3n) / 4n) : 0n;
  const total = t + g,
    closedForm = (1n << BigInt(2 * (qubits - 1))) - (1n << BigInt(qubits));
  if (total > closedForm) throw new Error('Recursive native count contradicts analytic bound');
  return {
    qubits,
    constructionCalls: total.toString(),
    phaseCorrectionCalls: g.toString(),
    closedFormUpperBound: closedForm.toString(),
    scope: 'declared-native-parallel-ZZ-call-count-not-depth' as const,
  };
}
