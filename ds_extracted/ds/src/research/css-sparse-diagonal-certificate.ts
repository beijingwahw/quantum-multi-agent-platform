import { parseBinaryRow, gf2Rank, oddParity, binaryMaskToRow } from './binary-linear.js';
import { solveDyadicModularSystem, minimizeDyadicSupport } from './dyadic-modular-solve.js';
import type { CssDiagonalPhaseTerm } from './css-diagonal-certificate.js';

/** Algebraic logical-action certificate inspired by the gauge invariance and
 * diagonal hierarchy characterization in arXiv:2612.41411v1, Eq. (8), Lemma 6.
 * No constant-depth circuit construction or topological code family is assumed.
 * A restricted sector fixes specified logical computational bits to zero.
 */
export interface CssSparseDiagonalRequest {
  readonly physicalQubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly logicalX: readonly string[];
  readonly precision: number;
  readonly phaseTerms: readonly CssDiagonalPhaseTerm[];
  readonly fixedLogicalZero?: readonly number[];
  /** Logical indices in the full basis; global phase is ignored in this comparison. */
  readonly expectedLogicalTerms?: readonly CssDiagonalPhaseTerm[];
  /** Optional exact restricted polynomial in X-generator then active-logical variable order. */
  readonly includeRestrictedPolynomial?: boolean;
  readonly maxMonomials: number;
  readonly maxOperations: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const bit = (i: number) => 1n << BigInt(i);
const weight = (x: bigint) => {
  let n = 0;
  for (let s = x; s !== 0n; s &= s - 1n) n++;
  return n;
};
class BudgetExhausted extends Error {}
type Polynomial = Map<bigint, bigint>;
export function certifyCssSparseDiagonalAction(r: CssSparseDiagonalRequest) {
  const { physicalQubits: n, precision, phaseTerms, maxMonomials, maxOperations } = r;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    !Number.isSafeInteger(precision) ||
    precision < 1 ||
    precision > 16 ||
    !Number.isSafeInteger(maxMonomials) ||
    maxMonomials < 1 ||
    maxMonomials > 262144 ||
    !Number.isSafeInteger(maxOperations) ||
    maxOperations < 1 ||
    maxOperations > 5_000_000 ||
    !isArray(phaseTerms) ||
    phaseTerms.length > 65536 ||
    ![r.xChecks, r.zChecks, r.logicalX].every((a) => isArray(a) && a.length <= n)
  )
    throw new RangeError('Invalid sparse CSS phase certificate domain');
  const parse = (rows: readonly string[], label: string) =>
    Array.from(rows, (v) => parseBinaryRow(v, n, label));
  const x = parse(r.xChecks, 'X'),
    z = parse(r.zChecks, 'Z'),
    logical = parse(r.logicalX, 'logical X');
  if (
    gf2Rank(x) !== x.length ||
    gf2Rank(z) !== z.length ||
    x.some((v) => z.some((w) => oddParity(v & w)))
  )
    throw new RangeError('CSS checks must be independent and commute');
  const k = n - x.length - z.length;
  if (
    k !== logical.length ||
    gf2Rank([...x, ...logical]) !== x.length + k ||
    logical.some((v) => z.some((w) => oddParity(v & w)))
  )
    throw new RangeError('Logical representatives must span ker(Z) modulo X');
  const fixed = r.fixedLogicalZero ?? [];
  if (
    !isArray(fixed) ||
    new Set(fixed).size !== fixed.length ||
    fixed.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= k)
  )
    throw new RangeError('Invalid fixed logical sector');
  const modulus = bit(precision),
    mod = (v: bigint) => v & (modulus - 1n);
  const active = Array.from({ length: k }, (_, i) => i).filter((i) => !fixed.includes(i));
  const generators = [...x, ...active.map((i) => logical[i]!)];
  const stabilizerMask = bit(x.length) - 1n;
  const terms = Array.from(phaseTerms, (t) => {
    if (
      !Number.isSafeInteger(t.exponent) ||
      !isArray(t.qubits) ||
      t.qubits.length > n ||
      new Set(t.qubits).size !== t.qubits.length
    )
      throw new RangeError('Invalid sparse physical phase term');
    let mask = 0n;
    for (const q of t.qubits) {
      if (!Number.isSafeInteger(q) || q < 0 || q >= n)
        throw new RangeError('Invalid phase support');
      mask |= bit(q);
    }
    return { mask, exponent: mod(BigInt(t.exponent)), qubits: t.qubits };
  });
  const expected = r.expectedLogicalTerms === undefined ? null : new Map<bigint, bigint>();
  if (expected !== null) {
    if (!isArray(r.expectedLogicalTerms) || r.expectedLogicalTerms!.length > 65536)
      throw new RangeError('Invalid expected logical phase terms');
    for (const t of r.expectedLogicalTerms!) {
      if (
        !Number.isSafeInteger(t.exponent) ||
        !isArray(t.qubits) ||
        t.qubits.length > k ||
        new Set(t.qubits).size !== t.qubits.length
      )
        throw new RangeError('Invalid expected logical phase term');
      let mask = 0n;
      for (const q of t.qubits) {
        if (!active.includes(q))
          throw new RangeError('Expected term outside active logical sector');
        mask |= bit(x.length + active.indexOf(q));
      }
      if (mask === 0n) continue;
      const c = mod((expected.get(mask) ?? 0n) + BigInt(t.exponent));
      if (c === 0n) expected.delete(mask);
      else expected.set(mask, c);
    }
  }
  const common = {
    physicalQubits: n,
    logicalQubits: k,
    activeLogicalQubits: active,
    scope: fixed.length === 0 ? 'full-code' : 'fixed-zero-sector',
    implicitBasisStates: bit(generators.length).toString(),
    precision,
  };
  let operations = 0,
    peakMonomials = 0;
  function charge(count = 1) {
    operations += count;
    if (operations > maxOperations) throw new BudgetExhausted();
  }
  function add(p: Polynomial, key: bigint, value: bigint) {
    charge();
    const next = mod((p.get(key) ?? 0n) + value);
    if (next === 0n) p.delete(key);
    else p.set(key, next);
    peakMonomials = Math.max(peakMonomials, p.size);
    if (p.size > maxMonomials) throw new BudgetExhausted();
  }
  const cache = new Map<number, Polynomial>();
  let cachedTerms = 0;
  function parity(q: number): Polynomial {
    const old = cache.get(q);
    if (old !== undefined) return old;
    const p: Polynomial = new Map();
    for (let j = 0; j < generators.length; j++)
      if ((generators[j]! & bit(q)) !== 0n) {
        // XOR(p,b) = p + b - 2 p b, with Boolean idempotence.
        const original = [...p];
        add(p, bit(j), 1n);
        for (const [key, value] of original) add(p, key | bit(j), -2n * value);
      }
    cachedTerms += p.size;
    if (cachedTerms > maxMonomials) throw new BudgetExhausted();
    cache.set(q, p);
    return p;
  }
  const result: Polynomial = new Map();
  try {
    for (const term of terms) {
      if (term.exponent === 0n) continue;
      let product: Polynomial = new Map([[0n, term.exponent]]);
      for (const q of term.qubits) {
        const next: Polynomial = new Map(),
          p = parity(q);
        for (const [a, av] of product) for (const [b, bv] of p) add(next, a | b, av * bv);
        product = next;
        if (product.size === 0) break;
      }
      for (const [a, c] of product) add(result, a, c);
    }
  } catch (e) {
    if (!(e instanceof BudgetExhausted)) throw e;
    return {
      ...common,
      status: 'budget-exceeded' as const,
      operations,
      peakMonomials,
      logicalTerms: null,
      globalExponent: null,
      minimumDiagonalHierarchyLevel: null,
      witness: null,
      matchesExpected: null,
      targetWitness: null,
      restrictedTerms: null,
    };
  }
  const restrictedTerms =
    r.includeRestrictedPolynomial === true
      ? [...result]
          .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
          .map(([mask, coefficient]) => ({
            generatorMask: mask.toString(),
            exponent: Number(coefficient),
          }))
      : null;
  let offending: bigint | undefined;
  for (const [mask] of result)
    if (
      (mask & stabilizerMask) !== 0n &&
      (offending === undefined || weight(mask) < weight(offending))
    )
      offending = mask;
  const physical = (vars: bigint) =>
    generators.reduce((w, g, i) => ((vars & bit(i)) === 0n ? w : w ^ g), 0n);
  function evalPhysical(w: bigint) {
    return mod(terms.reduce((c, t) => ((w & t.mask) === t.mask ? c + t.exponent : c), 0n));
  }
  if (offending !== undefined) {
    const a = physical(offending),
      b = physical(offending & ~stabilizerMask),
      difference = mod(evalPhysical(a) - evalPhysical(b));
    if (difference === 0n || difference !== result.get(offending))
      throw new Error('Sparse phase witness contradiction');
    return {
      ...common,
      status: 'not-preserved' as const,
      operations,
      peakMonomials,
      logicalTerms: null,
      globalExponent: null,
      minimumDiagonalHierarchyLevel: null,
      witness: {
        firstPhysicalBasis: binaryMaskToRow(a, n),
        secondPhysicalBasis: binaryMaskToRow(b, n),
        differenceExponent: Number(difference),
      },
      matchesExpected: null,
      targetWitness: null,
      restrictedTerms,
    };
  }
  let minimumDiagonalHierarchyLevel = 0;
  const logicalTerms = [...result]
    .filter(([mask]) => mask !== 0n)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([mask, value]) => {
      const qubits = active.filter((_, i) => (mask & bit(x.length + i)) !== 0n);
      let v = 0,
        remaining = value;
      while ((remaining & 1n) === 0n) {
        v++;
        remaining >>= 1n;
      }
      minimumDiagonalHierarchyLevel = Math.max(
        minimumDiagonalHierarchyLevel,
        precision - v + qubits.length - 1,
      );
      return { qubits, exponent: Number(value) };
    });
  let mismatch: bigint | undefined;
  if (expected !== null) {
    const masks = new Set([...result.keys(), ...expected.keys()]);
    for (const mask of masks)
      if (
        mask !== 0n &&
        (result.get(mask) ?? 0n) !== (expected.get(mask) ?? 0n) &&
        (mismatch === undefined || weight(mask) < weight(mismatch))
      )
        mismatch = mask;
  }
  const evaluate = (p: Polynomial, mask: bigint) =>
    mod([...p].reduce((s, [m, c]) => (m !== 0n && (m & mask) === m ? s + c : s), 0n));
  const targetWitness =
    mismatch === undefined
      ? null
      : {
          logicalBasis: binaryMaskToRow(
            active.reduce(
              (s, q, i) => ((mismatch & bit(x.length + i)) !== 0n ? s | bit(q) : s),
              0n,
            ),
            k,
          ),
          expectedExponent: Number(evaluate(expected!, mismatch)),
          observedExponent: Number(evaluate(result, mismatch)),
        };
  return {
    ...common,
    status: mismatch === undefined ? ('certified' as const) : ('logical-target-mismatch' as const),
    operations,
    peakMonomials,
    logicalTerms,
    globalExponent: Number(result.get(0n) ?? 0n),
    minimumDiagonalHierarchyLevel,
    witness: null,
    matchesExpected: expected === null ? null : mismatch === undefined,
    targetWitness,
    restrictedTerms,
  };
}

/** Synthesize a logical phase from a declared finite physical monomial menu.
 * Restrict every candidate to generator variables, impose zero coefficients
 * for all stabilizer-dependent terms and target coefficients for active
 * logical terms, then solve the resulting dyadic modular linear system.
 * Feasibility does not imply constant depth, distance, or fault tolerance.
 */
export interface CssDiagonalSynthesisRequest extends Omit<
  CssSparseDiagonalRequest,
  'phaseTerms' | 'expectedLogicalTerms' | 'includeRestrictedPolynomial'
> {
  readonly candidateSupports: ReadonlyArray<readonly number[]>;
  readonly targetTerms: readonly CssDiagonalPhaseTerm[];
  /** Optional exact cardinality search within the declared menu. */
  readonly minimizeSupportMaxSubsets?: number;
}
export function synthesizeCssSparseDiagonalAction(r: CssDiagonalSynthesisRequest) {
  const { candidateSupports, targetTerms, maxOperations } = r;
  if (!isArray(candidateSupports) || candidateSupports.length > 128)
    throw new RangeError('Invalid bounded candidate monomial menu');
  const base = {
    physicalQubits: r.physicalQubits,
    xChecks: r.xChecks,
    zChecks: r.zChecks,
    logicalX: r.logicalX,
    precision: r.precision,
    maxMonomials: r.maxMonomials,
    maxOperations,
    ...(r.fixedLogicalZero === undefined ? {} : { fixedLogicalZero: r.fixedLogicalZero }),
  };
  const domain = certifyCssSparseDiagonalAction({
    ...base,
    phaseTerms: [],
    expectedLogicalTerms: targetTerms,
  });
  const active = domain.activeLogicalQubits,
    M = bit(r.precision),
    mod = (v: bigint) => v & (M - 1n),
    seen = new Set<string>();
  const columns: Array<Map<bigint, number>> = [];
  const rowSet = new Set<bigint>();
  let used = domain.operations;
  const exhausted = () => ({
    status: 'budget-exceeded' as const,
    operations: used,
    rowMasks: null,
    phaseTerms: null,
    modular: null,
    certificate: null,
  });
  for (const support of candidateSupports) {
    if (
      !isArray(support) ||
      support.length > r.physicalQubits ||
      new Set(support).size !== support.length ||
      support.some((q) => !Number.isSafeInteger(q) || q < 0 || q >= r.physicalQubits)
    )
      throw new RangeError('Invalid synthesis candidate support');
    const key = [...support].sort((a, b) => a - b).join(',');
    if (seen.has(key)) throw new RangeError('Duplicate synthesis candidate support');
    seen.add(key);
    if (used >= maxOperations) return exhausted();
    const column = certifyCssSparseDiagonalAction({
      ...base,
      maxOperations: maxOperations - used,
      phaseTerms: [{ qubits: support, exponent: 1 }],
      includeRestrictedPolynomial: true,
    });
    used += column.operations;
    if (column.restrictedTerms === null) return exhausted();
    const terms = new Map<bigint, number>();
    for (const t of column.restrictedTerms) {
      const mask = BigInt(t.generatorMask);
      if (mask === 0n) continue;
      terms.set(mask, t.exponent);
      rowSet.add(mask);
    }
    if (rowSet.size > 128) return exhausted();
    columns.push(terms);
  }
  const target = new Map<bigint, bigint>();
  for (const term of targetTerms) {
    let mask = 0n;
    for (const q of term.qubits) mask |= bit(r.xChecks.length + active.indexOf(q));
    if (mask === 0n) continue;
    const value = mod((target.get(mask) ?? 0n) + BigInt(term.exponent));
    if (value === 0n) target.delete(mask);
    else target.set(mask, value);
  }
  for (const key of target.keys()) rowSet.add(key);
  if (rowSet.size > 128 || used >= maxOperations) return exhausted();
  const masks = [...rowSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const matrix = masks.map((mask) => columns.map((c) => c.get(mask) ?? 0)),
    rhs = masks.map((mask) => Number(target.get(mask) ?? 0n));
  const numeric = {
    precision: r.precision,
    matrix,
    rhs,
    columns: columns.length,
    maxOperations: maxOperations - used,
  };
  const modular =
    r.minimizeSupportMaxSubsets === undefined
      ? solveDyadicModularSystem(numeric)
      : minimizeDyadicSupport({ ...numeric, maxSubsets: r.minimizeSupportMaxSubsets });
  used += modular.operations;
  const rowMasks = masks.map(String);
  if (modular.status === 'budget-exceeded') return exhausted();
  if (modular.status === 'infeasible')
    return {
      status: 'infeasible' as const,
      operations: used,
      rowMasks,
      phaseTerms: null,
      modular,
      certificate: null,
    };
  const phaseTerms = candidateSupports
    .map((qubits, i) => ({ qubits: [...qubits], exponent: modular.solution[i]! }))
    .filter((t) => t.exponent !== 0);
  if (used >= maxOperations) return exhausted();
  const certificate = certifyCssSparseDiagonalAction({
    ...base,
    maxOperations: maxOperations - used,
    phaseTerms,
    expectedLogicalTerms: targetTerms,
  });
  used += certificate.operations;
  if (certificate.status === 'budget-exceeded') return exhausted();
  if (certificate.status !== 'certified' || certificate.matchesExpected !== true)
    throw new Error('Synthesized CSS diagonal target failed direct sparse replay');
  return {
    status: 'certified' as const,
    operations: used,
    rowMasks,
    phaseTerms,
    modular,
    certificate,
  };
}
