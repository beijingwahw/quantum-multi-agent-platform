import { createHash } from 'node:crypto';
import { parseBinaryRow, oddParity } from './binary-linear.js';
import {
  certifyTriorthogonalMatrix,
  type TriorthogonalMatrixRequest,
} from './triorthogonal-length.js';
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const arr = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}
function show(n: bigint, d: bigint) {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
export interface CorrelatedDistillationRequest {
  readonly code: TriorthogonalMatrixRequest;
  /** Groups are independent of one another, NOT independent within a group.
   * mask order is position order. Integer weights define a normalized rational
   * categorical distribution; omitted masks have explicitly zero mass. */
  readonly groups: ReadonlyArray<{
    readonly id: string;
    readonly positions: readonly number[];
    readonly outcomes: ReadonlyArray<{ readonly mask: string; readonly weight: string }>;
  }>;
  readonly maxStates: number;
  readonly maxTransitions: number;
}
/** Exact ideal triorthogonal postselection with independent groups of jointly
 * distributed input Z errors. Preserve the same marginals' different joint
 * behavior; never replace correlated prior-block outputs with product rates. */
export function evaluateCorrelatedDistillation(r: CorrelatedDistillationRequest) {
  const code = certifyTriorthogonalMatrix(r.code),
    n = code.qubits,
    k = code.logicalQubits;
  if (
    code.distanceZ.lowerBound < 2 ||
    !arr(r.groups) ||
    r.groups.length < 1 ||
    r.groups.length > n ||
    !int(r.maxStates, 1, 1 << 20) ||
    !int(r.maxTransitions, 1, 10_000_000)
  )
    throw new RangeError('Invalid correlated distillation context');
  const rows = Array.from(r.code.rows, (v) => parseBinaryRow(v, n, 'distillation')),
    L = rows.filter(oddParity),
    B: bigint[] = [],
    piv = new Map<number, bigint>();
  for (const row of rows.filter((v) => !oddParity(v))) {
    let x = row;
    while (x !== 0n) {
      const i = x.toString(2).length - 1,
        b = piv.get(i);
      if (b === undefined) {
        piv.set(i, x);
        B.push(row);
        break;
      }
      x ^= b;
    }
  }
  const h = B.length;
  if (h + k > 20 || k > 16) throw new RangeError('Correlated distillation state domain exceeded');
  const cols = Array.from({ length: n }, (_, i) =>
    [...B, ...L].reduce((v, x, j) => v | (Number((x >> BigInt(i)) & 1n) << j), 0),
  );
  const posSeen = new Set<number>(),
    ids = new Set<string>();
  let inputOutcomes = 0;
  const groups = r.groups.map((g) => {
    if (
      typeof g.id !== 'string' ||
      !g.id.trim() ||
      ids.has(g.id) ||
      !arr(g.positions) ||
      g.positions.length < 1 ||
      g.positions.length > 20 ||
      !arr(g.outcomes) ||
      g.outcomes.length < 1 ||
      g.outcomes.length > 1 << 20
    )
      throw new RangeError('Invalid correlated input group');
    ids.add(g.id);
    inputOutcomes += g.outcomes.length;
    if (inputOutcomes > r.maxTransitions)
      throw new RangeError('Correlated distillation input outcome work exceeded');
    for (const pos of g.positions) {
      if (!int(pos, 0, n - 1) || posSeen.has(pos))
        throw new RangeError('Input groups must form a disjoint position partition');
      posSeen.add(pos);
    }
    const seen = new Set<string>(),
      image = new Map<number, bigint>();
    let total = 0n;
    for (const o of g.outcomes) {
      if (
        typeof o.weight !== 'string' ||
        !/^(0|[1-9][0-9]{0,2047})$/.test(o.weight) ||
        seen.has(o.mask)
      )
        throw new RangeError('Invalid or duplicate categorical mask weight');
      seen.add(o.mask);
      const mask = parseBinaryRow(o.mask, g.positions.length, 'correlated input mask'),
        v = BigInt(o.weight);
      let response = 0;
      for (const [i, j] of g.positions.entries())
        if ((mask & (1n << BigInt(i))) !== 0n) response ^= cols[j]!;
      total += v;
      if (v !== 0n) image.set(response, (image.get(response) ?? 0n) + v);
    }
    if (total === 0n) throw new RangeError('Empty correlated group probability');
    return { total, image };
  });
  if (posSeen.size !== n) throw new RangeError('Input group partition omits physical position');
  let states = new Map<number, bigint>([[0, 1n]]),
    den = 1n,
    work = 0;
  for (const g of groups) {
    den *= g.total;
    if (den.toString(2).length > 32768)
      throw new RangeError('Correlated distillation exact denominator budget exceeded');
    const next = new Map<number, bigint>();
    for (const [s, a] of states)
      for (const [k, b] of g.image) {
        if (++work > r.maxTransitions)
          throw new RangeError('Correlated distillation transition work exceeded');
        next.set(s ^ k, (next.get(s ^ k) ?? 0n) + a * b);
      }
    if (next.size > r.maxStates) throw new RangeError('Correlated distillation states exhausted');
    states = next;
  }
  if ([...states.values()].reduce((v, x) => v + x, 0n) !== den)
    throw new Error('Correlated distillation probability conservation failed');
  let acceptance = 0n;
  const logical = new Map<number, bigint>();
  for (const [s, v] of states)
    if ((s & ((1 << h) - 1)) === 0) {
      acceptance += v;
      logical.set(s >>> h, v);
    }
  if (acceptance === 0n) throw new RangeError('Zero accepted correlated-input probability');
  const marginal = Array.from({ length: k }, (_, j) =>
    [...logical].reduce((v, [m, c]) => v + (m & (1 << j) ? c : 0n), 0n),
  );
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    codeDigest: code.matrixDigest,
    independentGroups: groups.length,
    acceptance: show(acceptance, den),
    conditionalAnyLogicalError: show(acceptance - (logical.get(0) ?? 0n), acceptance),
    conditionalLogicalMarginals: marginal.map((v) => show(v, acceptance)),
    acceptedLogicalDistribution: [...logical]
      .sort((a, b) => a[0] - b[0])
      .map(([logicalMask, v]) => ({ logicalMask, probability: show(v, acceptance) })),
    expectedRawInputsPerAcceptedOutput: show(BigInt(n) * den, BigInt(k) * acceptance),
    transitions: work,
    scope:
      'ideal-postselection-independent-input-groups-exact-correlations-not-circuit-level-distillation' as const,
  };
}
