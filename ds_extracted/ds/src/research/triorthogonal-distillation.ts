import { createHash } from 'node:crypto';
import { parseBinaryRow, oddParity } from './binary-linear.js';
import {
  certifyTriorthogonalMatrix,
  type TriorthogonalMatrixRequest,
} from './triorthogonal-length.js';
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}
function show(n: bigint, d: bigint) {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
export interface TriorthogonalDistillationRequest {
  readonly code: TriorthogonalMatrixRequest;
  readonly inputZError: { readonly numerator: number; readonly denominator: number };
  readonly maxStates: number;
  readonly maxTransitions: number;
}
/** Exact accepted logical-output distribution under independent identical
 * input Z errors and ideal Clifford operations. XOR convolution preserves
 * output correlations and postselection; it is not a circuit fault model or
 * a threshold claim. All syndrome and logical response columns derive from
 * the previously verified triorthogonal matrix. */
export function evaluateTriorthogonalDistillation(r: TriorthogonalDistillationRequest) {
  const code = certifyTriorthogonalMatrix(r.code),
    n = code.qubits,
    k = code.logicalQubits;
  if (code.distanceZ.lowerBound < 2)
    throw new RangeError('Distillation requires a verified distance-two-or-higher Z code');
  const p = r.inputZError;
  if (
    !int(p.numerator, 0, 1000000) ||
    !int(p.denominator, 1, 1000000) ||
    p.numerator > p.denominator ||
    !int(r.maxStates, 1, 1 << 20) ||
    !int(r.maxTransitions, 1, 10_000_000)
  )
    throw new RangeError('Invalid bounded distillation model');
  const rows = Array.from(r.code.rows, (v) => parseBinaryRow(v, n, 'distillation')),
    L = rows.filter(oddParity),
    B: bigint[] = [],
    piv = new Map<number, bigint>();
  for (const row of rows.filter((x) => !oddParity(x))) {
    let v = row;
    while (v !== 0n) {
      const i = v.toString(2).length - 1,
        b = piv.get(i);
      if (b === undefined) {
        piv.set(i, v);
        B.push(row);
        break;
      }
      v ^= b;
    }
  }
  const h = B.length;
  if (h !== code.independentEvenChecks || h + k > 20 || k > 16)
    throw new RangeError('Distillation syndrome-response state domain exceeded');
  const cols = Array.from({ length: n }, (_, i) =>
    [...B, ...L].reduce((v, x, j) => v | (Number((x >> BigInt(i)) & 1n) << j), 0),
  );
  const a = BigInt(p.numerator),
    b = BigInt(p.denominator),
    no = b - a;
  let states = new Map<number, bigint>([[0, 1n]]),
    work = 0;
  for (const col of cols) {
    const next = new Map<number, bigint>();
    const accumulate = (s: number, v: bigint) => {
      if (v !== 0n) next.set(s, (next.get(s) ?? 0n) + v);
    };
    for (const [s, v] of states) {
      work += 2;
      if (work > r.maxTransitions)
        throw new RangeError('Distillation transition work budget exceeded');
      accumulate(s, v * no);
      accumulate(s ^ col, v * a);
    }
    if (next.size > r.maxStates) throw new RangeError('Distillation state count budget exceeded');
    states = next;
  }
  const total = b ** BigInt(n),
    computed = [...states.values()].reduce((v, x) => v + x, 0n);
  if (total !== computed) throw new Error('Distillation probability conservation failure');
  const syndromeMask = (1 << h) - 1;
  const outcomes = new Map<number, bigint>();
  let accepted = 0n;
  for (const [s, v] of states)
    if ((s & syndromeMask) === 0) {
      accepted += v;
      outcomes.set(s >>> h, v);
    }
  if (accepted === 0n) throw new RangeError('Distillation has zero acceptance in declared model');
  const marginals = Array.from({ length: k }, (_, j) =>
    [...outcomes].reduce((v, [mask, m]) => v + (mask & (1 << j) ? m : 0n), 0n),
  );
  const pairs = [];
  for (let i = 0; i < k; i++)
    for (let j = i + 1; j < k; j++) {
      let joint = 0n;
      for (const [mask, v] of outcomes) if (mask & (1 << i) && mask & (1 << j)) joint += v;
      pairs.push({
        left: i,
        right: j,
        jointError: show(joint, accepted),
        covariance: show(joint * accepted - marginals[i]! * marginals[j]!, accepted * accepted),
      });
    }
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    codeDigest: code.matrixDigest,
    rawStates: n,
    outputStates: k,
    acceptance: show(accepted, total),
    conditionalAnyLogicalError: show(accepted - (outcomes.get(0) ?? 0n), accepted),
    conditionalLogicalMarginals: marginals.map((v) => show(v, accepted)),
    conditionalPairs: pairs,
    acceptedLogicalDistribution: [...outcomes]
      .sort((x, y) => x[0] - y[0])
      .map(([mask, v]) => ({ logicalMask: mask, probability: show(v, accepted) })),
    expectedRawPerAcceptedOutput: show(BigInt(n) * total, BigInt(k) * accepted),
    statesEnumerated: states.size,
    transitions: work,
    scope:
      'independent-identical-input-Z-errors-ideal-postselection-not-circuit-level-distillation-threshold' as const,
  };
}
