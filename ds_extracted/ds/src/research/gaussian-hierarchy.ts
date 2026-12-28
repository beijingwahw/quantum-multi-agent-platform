import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import {
  rationalPiTrigIntervals,
  TRIG_INTERVAL_SCALE,
  type FixedTrigInterval,
} from '../utils/rational-trig-interval.js';

export interface SignedMajoranaPermutation {
  /** Column j maps to destinationBySource[j] with signBySource[j]. */
  readonly destinationBySource: readonly number[];
  readonly signBySource: readonly number[];
}
export interface GaussianHierarchyNormalForm {
  readonly modes: number;
  /** D rotation angle = numerator * pi / 2^angleDenominatorPower. */
  readonly angleDenominatorPower: number;
  readonly angleNumerators: readonly number[];
  readonly left: SignedMajoranaPermutation;
  readonly right: SignedMajoranaPermutation;
}
export interface GaussianHierarchyCertificate {
  readonly normalFormDigest: string;
  readonly minimumHierarchyLevel: number;
  readonly parityPreserving: boolean;
  readonly particlePreserving: boolean;
  readonly semiClifford: boolean;
  readonly tCountUpperLevel3: number | null;
  readonly tDepthUpperLevel3: number | null;
  readonly majoranaTransferApprox: ReadonlyArray<readonly number[]>;
  readonly scope: 'exact-symbolic-generalized-gaussian-normal-form';
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const abs = (x: bigint) => (x < 0n ? -x : x);
const integer = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const mod = (v: bigint, m: bigint) => ((v % m) + m) % m;
function validateSigned(p: SignedMajoranaPermutation, d: number): number {
  if (
    !isArray(p.destinationBySource) ||
    p.destinationBySource.length !== d ||
    new Set(p.destinationBySource).size !== d ||
    Array.from(p.destinationBySource).some((i) => !integer(i, 0, d - 1)) ||
    !isArray(p.signBySource) ||
    p.signBySource.length !== d ||
    Array.from(p.signBySource).some((s) => s !== 1 && s !== -1)
  )
    throw new RangeError('Invalid signed Majorana permutation');
  let det = p.signBySource.reduce((v, s) => v * s, 1);
  for (let i = 0; i < d; i++)
    for (let j = 0; j < i; j++)
      if (p.destinationBySource[j]! > p.destinationBySource[i]!) det = -det;
  return det;
}
function trig(numerator: bigint, power: number): readonly [number, number] {
  const d = 1n << BigInt(power),
    n = mod(numerator, 2n * d);
  // Handle exact signed permutation cases without misleading tiny sin/cos residues.
  if (n === 0n) return [1, 0];
  if (n === d) return [-1, 0];
  if (2n * n === d) return [0, 1];
  if (2n * n === 3n * d) return [0, -1];
  const theta = (Math.PI * Number(n)) / Number(d);
  return [Math.cos(theta), Math.sin(theta)];
}
/** arXiv:2612.39927v1 Theorem 1, Corollaries 1–3. Exact symbolic normal
 * form with generalized matchgate-Clifford signed permutations, dressed
 * disjoint dyadic Majorana rotations. Inversion/global phase is implicit in
 * the Majorana representation. A level-2 signed permutation is Pauli iff
 * it is diagonal. Level-3 odd pi/4 rotations each require at most one T or
 * T†, with T-depth <=1 in the abstract ancilla-free Clifford+T model. */
export function certifyGaussianHierarchyNormalForm(
  f: GaussianHierarchyNormalForm,
): GaussianHierarchyCertificate {
  const { modes: n, angleDenominatorPower: p, angleNumerators, left, right } = f;
  if (
    !integer(n, 1, 64) ||
    !integer(p, 0, 30) ||
    !isArray(angleNumerators) ||
    angleNumerators.length !== n ||
    Array.from(angleNumerators).some((x) => !Number.isSafeInteger(x))
  )
    throw new RangeError('Invalid bounded Gaussian normal form');
  const d = 2 * n,
    detL = validateSigned(left, d),
    detR = validateSigned(right, d),
    period = 1n << BigInt(p + 1);
  const angles = angleNumerators.map((m) => mod(BigInt(m), period));
  let minimum = 1;
  for (const m of angles) {
    if (m === 0n) continue;
    let reduced = m,
      remaining = p;
    while (remaining > 0 && reduced % 2n === 0n) {
      reduced /= 2n;
      remaining--;
    }
    minimum = Math.max(minimum, remaining + 1);
  }
  const out = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  // Every coefficient is exactly cos(pi * phase / angleScale). Canonicalize
  // to [0,pi], where cosine is strictly monotone, so equality and sign flips
  // for R Omega = Omega R are decidable without numerical matrix products.
  const angleScale = period;
  const canonical = (phase: bigint) => {
    const v = mod(phase, 2n * angleScale);
    return v > angleScale ? 2n * angleScale - v : v;
  };
  const negative = (phase: bigint) => canonical(phase + angleScale);
  const symbol = Array.from({ length: d }, () => new Array<bigint>(d).fill(angleScale / 2n));
  for (let col = 0; col < d; col++) {
    const mid = right.destinationBySource[col]!,
      pair = mid >> 1,
      [co, si] = trig(angles[pair]!, p),
      rSign = right.signBySource[col]!;
    const cosPhase = 2n * angles[pair]!,
      sinPhase = angleScale / 2n - cosPhase;
    const entries: ReadonlyArray<readonly [number, number, bigint]> =
      mid % 2 === 0
        ? [
            [2 * pair, co, cosPhase],
            [2 * pair + 1, -si, sinPhase + angleScale],
          ]
        : [
            [2 * pair, si, sinPhase],
            [2 * pair + 1, co, cosPhase],
          ];
    for (const [i, v, phase] of entries) {
      const row = left.destinationBySource[i]!,
        sign = left.signBySource[i]! * rSign;
      out[row]![col] = sign * v;
      symbol[row]![col] = canonical(phase + (sign === -1 ? angleScale : 0n));
    }
  }
  // Only if all angles are Pauli/Clifford is the exact transfer a signed permutation.
  if (minimum <= 2) {
    minimum = symbol.every((row, i) =>
      row.every((v, j) => (i === j ? v === 0n || v === angleScale : v === angleScale / 2n)),
    )
      ? 1
      : 2;
  }
  let tCount: number | null = null,
    tDepth: number | null = null;
  if (minimum <= 3) {
    tCount = 0;
    if (minimum === 3) {
      for (const m of angles) {
        // Convert the exact dyadic numerator to pi/4 units and count odd residues.
        const scaled = p >= 2 ? m / (1n << BigInt(p - 2)) : m * (1n << BigInt(2 - p));
        if (scaled % 2n === 1n) tCount++;
      }
    }
    tDepth = tCount === 0 ? 0 : 1;
  }
  let particlePreserving = true;
  for (let i = 0; i < d; i++)
    for (let j = 0; j < d; j++) {
      const right = j % 2 === 0 ? negative(symbol[i]![j + 1]!) : symbol[i]![j - 1]!;
      const left = i % 2 === 0 ? symbol[i + 1]![j]! : negative(symbol[i - 1]![j]!);
      if (right !== left) particlePreserving = false;
    }
  if (particlePreserving && detL * detR !== 1)
    throw new Error('Symplectic orthogonal parity invariant violated');
  return {
    normalFormDigest: hash({
      modes: n,
      angleDenominatorPower: p,
      angleNumerators: angles.map((m) => m.toString()),
      left: {
        destinationBySource: [...left.destinationBySource],
        signBySource: [...left.signBySource],
      },
      right: {
        destinationBySource: [...right.destinationBySource],
        signBySource: [...right.signBySource],
      },
    }),
    minimumHierarchyLevel: minimum,
    parityPreserving: detL * detR === 1,
    particlePreserving,
    semiClifford: true,
    tCountUpperLevel3: tCount,
    tDepthUpperLevel3: tDepth,
    majoranaTransferApprox: out,
    scope: 'exact-symbolic-generalized-gaussian-normal-form',
  };
}
export interface GaussianHierarchyMembershipRequest {
  readonly level: number;
  readonly modes: number;
  readonly majoranaTransfer: ReadonlyArray<readonly number[]>;
  /** Independently justified entrywise error bound on input matrix. */
  readonly maxEntryError: number;
}
export type GaussianHierarchyMembershipResult =
  | {
      readonly status: 'insufficient-precision' | 'excluded-at-declared-level';
      readonly reason: string;
    }
  | {
      readonly status: 'compatible-with-declared-entrywise-error';
      readonly normalForm: GaussianHierarchyNormalForm;
      readonly certificate: GaussianHierarchyCertificate;
      readonly maxObservedEntryDifference: number;
      readonly ambiguousBlocks: number;
      readonly candidateProvenWithinDeclaredError: boolean;
      readonly intervalMethod: 'directed-BigInt-Machin-Taylor';
    };
/** Bounded compatibility test of the normal-form support structure. Under
 * the declared entrywise uncertainty, a level-k candidate has zero or two
 * dyadic rotation entries per column (signed permutation singles allowed).
 * If nonzero magnitude is separated from zero, bipartite row/column support
 * components must be disjoint 1x1 or complete 2x2 blocks. Search the bounded
 * dyadic grid by monotone certified intervals (logarithmic in grid size)
 * and reconstruct a symbolic normal form. Refutation is only of
 * compatibility with the promised model and uncertainty; compatibility
 * does not prove that the unknown measured operation equals the candidate.
 */
export function testGaussianHierarchyCompatibility(
  r: GaussianHierarchyMembershipRequest,
): GaussianHierarchyMembershipResult {
  const { modes: n, level: k, majoranaTransfer: m, maxEntryError: e } = r,
    d = 2 * n;
  if (
    !integer(n, 1, 64) ||
    !integer(k, 2, 30) ||
    !Number.isFinite(e) ||
    e < 0 ||
    !isArray(m) ||
    m.length !== d ||
    Array.from(m).some(
      (row) =>
        !isArray(row) || row.length !== d || Array.from(row).some((x) => !Number.isFinite(x)),
    )
  )
    throw new RangeError('Invalid bounded Majorana transfer matrix or uncertainty');
  const uncertainty = exactBinary64Units(e),
    minimumNonzeroLower = exactBinary64Units(2 ** (2 - k));
  // sin(theta)>=2 theta/pi on [0,pi/2]: a rigorous dyadic lower bound.
  if (3n * uncertainty >= minimumNonzeroLower)
    return {
      status: 'insufficient-precision',
      reason: 'entrywise uncertainty does not separate nonzero grid entries',
    };
  const units = m.map((row) => row.map(exactBinary64Units));
  const columns = Array.from({ length: d }, (_, j) =>
    Array.from({ length: d }, (_, i) => i).filter((i) => abs(units[i]![j]!) > uncertainty),
  );
  const rows = Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => j).filter((j) => abs(units[i]![j]!) > uncertainty),
  );
  const signed = (v: FixedTrigInterval, s: number): FixedTrigInterval =>
    s === 1 ? v : { lower: -v.upper, upper: -v.lower };
  function compare(v: FixedTrigInterval, u: bigint) {
    const lo = (u - uncertainty) * TRIG_INTERVAL_SCALE,
      hi = (u + uncertainty) * TRIG_INTERVAL_SCALE,
      a = v.lower << 1074n,
      b = v.upper << 1074n;
    return { possible: a <= hi && b >= lo, contained: a >= lo && b <= hi };
  }
  const grid = new Map<number, ReturnType<typeof rationalPiTrigIntervals>>();
  const gridAt = (num: number) => {
    let v = grid.get(num);
    if (!v) {
      v = rationalPiTrigIntervals(BigInt(num), 1n << BigInt(k - 1));
      grid.set(num, v);
    }
    return v;
  };
  const quarter = 2 ** (k - 2);
  function candidateRange(
    get: (r: number) => FixedTrigInterval,
    increasing: boolean,
    u: bigint,
  ): readonly [number, number] {
    const lo = (u - uncertainty) * TRIG_INTERVAL_SCALE,
      hi = (u + uncertainty) * TRIG_INTERVAL_SCALE;
    // Definite ordering excludes whole prefixes/suffixes by monotonicity of
    // the underlying true sine/cosine, even when a bound overlaps the cutoff.
    const before = (r: number) => {
      const v = get(r);
      return increasing ? v.upper << 1074n < lo : v.lower << 1074n > hi;
    };
    const after = (r: number) => {
      const v = get(r);
      return increasing ? v.lower << 1074n > hi : v.upper << 1074n < lo;
    };
    let l = 1,
      h = quarter;
    while (l < h) {
      const mid = Math.floor((l + h) / 2);
      if (before(mid)) l = mid + 1;
      else h = mid;
    }
    const first = l;
    l = 0;
    h = quarter - 1;
    while (l < h) {
      const mid = Math.ceil((l + h) / 2);
      if (after(mid)) h = mid - 1;
      else l = mid;
    }
    return [first, l];
  }

  const excluded = (reason: string): GaussianHierarchyMembershipResult => ({
    status: 'excluded-at-declared-level',
    reason,
  });
  if (
    columns.some((v) => v.length < 1 || v.length > 2) ||
    rows.some((v) => v.length < 1 || v.length > 2)
  )
    return excluded('support is not one or two entries per row and column');
  const seenCols = new Set<number>(),
    seenRows = new Set<number>();
  const pairs: Array<{ rows: number[]; cols: number[]; m: number; reflection: number }> = [],
    single: Array<{ row: number; col: number; sign: number }> = [];
  let ambiguousBlocks = 0,
    candidateProvenWithinDeclaredError = true;
  for (let col = 0; col < d; col++) {
    if (seenCols.has(col)) continue;
    const rowSet = new Set<number>(),
      colSet = new Set<number>([col]),
      queue = [col];
    for (const c of queue)
      for (const i of columns[c]!) {
        rowSet.add(i);
        for (const j of rows[i]!)
          if (!colSet.has(j)) {
            colSet.add(j);
            queue.push(j);
          }
      }
    const rs = [...rowSet].sort((a, b) => a - b),
      cs = [...colSet].sort((a, b) => a - b);
    for (const c of cs) seenCols.add(c);
    for (const i of rs) seenRows.add(i);
    if (rs.length === 1 && cs.length === 1) {
      const v = units[rs[0]!]![cs[0]!]!;
      if (abs(abs(v) - exactBinary64Units(1)) > uncertainty)
        return excluded('singleton is incompatible with signed permutation');
      single.push({ row: rs[0]!, col: cs[0]!, sign: v < 0n ? -1 : 1 });
      continue;
    }
    if (
      rs.length !== 2 ||
      cs.length !== 2 ||
      cs.some((c) => columns[c]!.length !== 2) ||
      rs.some((i) => rows[i]!.length !== 2)
    )
      return excluded('support is not a disjoint complete 2x2 rotation block');
    let selected: { m: number; reflection: number; contained: boolean } | null = null,
      matches = 0;
    // First column is (cos(theta),-sin(theta)); separated nonzero entries
    // determine signs, leaving a monotone first-quadrant search in magnitudes.
    const observedCos = units[rs[0]!]![cs[0]!]!,
      observedSin = -units[rs[1]!]![cs[0]!]!;
    const [cl, ch] = candidateRange((r) => gridAt(r).cos, false, abs(observedCos));
    const [sl, sh] = candidateRange((r) => gridAt(r).sin, true, abs(observedSin));
    const low = Math.max(cl, sl),
      high = Math.min(ch, sh);
    if (high - low + 1 > 16)
      return {
        status: 'insufficient-precision',
        reason: 'bounded candidate interval is not separated',
      };
    for (let base = low; base <= high; base++) {
      const num =
        observedCos > 0n
          ? observedSin > 0n
            ? base
            : 4 * quarter - base
          : observedSin > 0n
            ? 2 * quarter - base
            : 2 * quarter + base;
      const { cos: co, sin: si } = gridAt(num);
      for (const sign of [1, -1]) {
        const model = [
          [co, signed(si, sign)],
          [signed(si, -1), signed(co, sign)],
        ];
        const comparisons = rs.flatMap((i, a) =>
          cs.map((j, b) => compare(model[a]![b]!, units[i]![j]!)),
        );
        if (comparisons.every((x) => x.possible)) {
          matches++;
          const contained = comparisons.every((x) => x.contained);
          if (!selected || (contained && !selected.contained))
            selected = { m: num, reflection: sign, contained };
        }
      }
    }
    if (!selected) return excluded('rotation block is incompatible with the declared dyadic grid');
    if (matches > 1) ambiguousBlocks++;
    candidateProvenWithinDeclaredError &&= selected.contained;
    pairs.push({ rows: rs, cols: cs, m: selected.m, reflection: selected.reflection });
  }
  if (seenRows.size !== d || single.length % 2 !== 0)
    return excluded('incomplete orthogonal support partition');
  const leftD = new Array<number>(d),
    leftS = new Array<number>(d).fill(1),
    rightD = new Array<number>(d),
    rightS = new Array<number>(d).fill(1),
    angleNumerators: number[] = [];
  let offset = 0;
  for (const pair of pairs) {
    angleNumerators.push(pair.m);
    leftD[offset] = pair.rows[0]!;
    leftD[offset + 1] = pair.rows[1]!;
    rightD[pair.cols[0]!] = offset;
    rightD[pair.cols[1]!] = offset + 1;
    rightS[pair.cols[1]!] = pair.reflection;
    offset += 2;
  }
  for (let i = 0; i < single.length; i += 2) {
    angleNumerators.push(0);
    for (let j = 0; j < 2; j++) {
      const s = single[i + j]!;
      leftD[offset + j] = s.row;
      rightD[s.col] = offset + j;
      rightS[s.col] = s.sign;
    }
    offset += 2;
  }
  const normalForm = {
    modes: n,
    angleDenominatorPower: k - 1,
    angleNumerators,
    left: { destinationBySource: leftD, signBySource: leftS },
    right: { destinationBySource: rightD, signBySource: rightS },
  };
  const certificate = certifyGaussianHierarchyNormalForm(normalForm);
  let maxObservedEntryDifference = 0;
  for (let i = 0; i < d; i++)
    for (let j = 0; j < d; j++)
      maxObservedEntryDifference = Math.max(
        maxObservedEntryDifference,
        Math.abs(m[i]![j]! - certificate.majoranaTransferApprox[i]![j]!),
      );
  if (certificate.minimumHierarchyLevel > k)
    throw new Error('Inconsistent Gaussian grid reconstruction');
  return {
    status: 'compatible-with-declared-entrywise-error',
    normalForm,
    certificate,
    maxObservedEntryDifference,
    ambiguousBlocks,
    candidateProvenWithinDeclaredError,
    intervalMethod: 'directed-BigInt-Machin-Taylor',
  };
}
