import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface SpectrumRational {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface FiniteSpectrumPolynomialRequest {
  readonly nodes: ReadonlyArray<{
    readonly x: SpectrumRational;
    readonly target: SpectrumRational;
  }>;
  /** If omitted, construct the unique degree <= nodes.length-1 interpolant. */
  readonly powerCoefficients?: readonly SpectrumRational[];
  readonly parity: 'even' | 'odd' | 'unrestricted';
  readonly tolerance: SpectrumRational;
  readonly normBudget: SpectrumRational;
  readonly maxCells: number;
  readonly maxIntegerBits: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
function choose(n: number, k: number) {
  if (k < 0 || k > n) return 0n;
  let result = 1n;
  const low = Math.min(k, n - k);
  for (let i = 1; i <= low; i++) result = (result * BigInt(n - i + 1)) / BigInt(i);
  return result;
}
/** Exact finite-spectrum interpolation and real interval-norm certificate,
 * motivated by arXiv:2612.46795v1. A low algebraic degree does not imply
 * bounded norm. Bernstein subdivision gives a replayable sufficient norm
 * proof or an exact counterexample, never a quantum circuit/query claim.
 */
export function certifyFiniteSpectrumPolynomial(r: FiniteSpectrumPolynomialRequest) {
  if (
    !int(r.nodes.length, 1, 12) ||
    !int(r.maxCells, 1, 4096) ||
    !['even', 'odd', 'unrestricted'].includes(r.parity) ||
    (r.powerCoefficients !== undefined && !int(r.powerCoefficients.length, 1, 33))
  )
    throw new RangeError('Invalid finite-spectrum polynomial domain');
  const Q = boundedComplexRational(r.maxIntegerBits),
    zero = Q.f(0n),
    one = Q.f(1n),
    minusOne = Q.f(-1n),
    ser = serializeSignedRational;
  const cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
  const abs = (a: SignedRational) => (a.n < 0n ? Q.neg(a) : a);
  const div = (a: SignedRational, b: SignedRational) => {
    if (b.n === 0n) throw new RangeError('Duplicate spectrum node');
    return Q.f(a.n * b.d * (b.n < 0n ? -1n : 1n), a.d * (b.n < 0n ? -b.n : b.n));
  };
  const read = (v: SpectrumRational) =>
    Q.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re;
  const norm = read(r.normBudget),
    eps = read(r.tolerance);
  if (norm.n <= 0n || cmp(norm, one) > 0n || eps.n < 0n || cmp(eps, one) > 0n)
    throw new RangeError('Invalid polynomial norm or approximation budget');
  const nodes = r.nodes.map((x) => ({ x: read(x.x), y: read(x.target) }));
  for (const [i, node] of nodes.entries()) {
    if (
      cmp(abs(node.x), one) > 0n ||
      cmp(abs(node.y), one) > 0n ||
      nodes.slice(0, i).some((s) => cmp(s.x, node.x) === 0n)
    )
      throw new RangeError('Invalid or duplicate encoded node');
  }
  function multiplyLinear(p: readonly SignedRational[], root: SignedRational) {
    const out = Array<SignedRational>(p.length + 1).fill(zero);
    for (const [i, v] of p.entries()) {
      out[i] = Q.sub(out[i]!, Q.mul(v, root));
      out[i + 1] = Q.add(out[i + 1]!, v);
    }
    return out;
  }
  let coeff: SignedRational[];
  if (r.powerCoefficients !== undefined) coeff = Array.from(r.powerCoefficients, read);
  else {
    coeff = Array<SignedRational>(nodes.length).fill(zero);
    for (const [i, node] of nodes.entries()) {
      let numerator = [one],
        denominator = one;
      for (const [j, other] of nodes.entries())
        if (j !== i) {
          numerator = multiplyLinear(numerator, other.x);
          denominator = Q.mul(denominator, Q.sub(node.x, other.x));
        }
      const weight = div(node.y, denominator);
      for (const [k, v] of numerator.entries()) coeff[k] = Q.add(coeff[k]!, Q.mul(v, weight));
    }
  }
  while (coeff.length > 1 && coeff.at(-1)!.n === 0n) coeff.pop();
  const degree = coeff.length - 1,
    paritySatisfied = coeff.every(
      (v, i) =>
        v.n === 0n || r.parity === 'unrestricted' || i % 2 === (r.parity === 'even' ? 0 : 1),
    );
  function evaluate(x: SignedRational) {
    return [...coeff].reverse().reduce((s, v) => Q.add(Q.mul(s, x), v), zero);
  }
  const nodeResults = nodes.map((n) => ({
    x: ser(n.x),
    target: ser(n.y),
    value: ser(evaluate(n.x)),
    absoluteError: abs(Q.sub(evaluate(n.x), n.y)),
  }));
  const maxNode = nodeResults.reduce(
    (a, b) => (cmp(a, b.absoluteError) > 0n ? a : b.absoluteError),
    zero,
  );
  // Transform x=2t-1, then express as degree-d Bernstein basis over t in [0,1].
  const power = Array.from({ length: degree + 1 }, (_, k) =>
    coeff.slice(k).reduce((sum, v, idx) => {
      const j = k + idx,
        weight = choose(j, k) * (1n << BigInt(k)) * (idx % 2 === 0 ? 1n : -1n);
      return Q.add(sum, Q.scale(v, weight));
    }, zero),
  );
  const bernstein = Array.from({ length: degree + 1 }, (_, i) =>
    power
      .slice(0, i + 1)
      .reduce((sum, v, k) => Q.add(sum, Q.scale(v, choose(i, k), choose(degree, k))), zero),
  );
  type Cell = { left: SignedRational; right: SignedRational; values: SignedRational[] };
  const pending: Cell[] = [{ left: minusOne, right: one, values: bernstein }],
    proof: Array<{
      left: ReturnType<typeof ser>;
      right: ReturnType<typeof ser>;
      upper: ReturnType<typeof ser>;
    }> = [];
  let cells = 0,
    maximum = zero,
    counterexample: { x: ReturnType<typeof ser>; value: ReturnType<typeof ser> } | null = null;
  while (pending.length > 0 && cells < r.maxCells) {
    const cell = pending.pop()!;
    cells++;
    const a = cell.values[0]!,
      b = cell.values.at(-1)!;
    if (cmp(abs(a), norm) > 0n || cmp(abs(b), norm) > 0n) {
      const left = cmp(abs(a), norm) > 0n;
      counterexample = { x: ser(left ? cell.left : cell.right), value: ser(left ? a : b) };
      break;
    }
    const upper = cell.values.reduce((m, v) => (cmp(m, abs(v)) >= 0n ? m : abs(v)), zero);
    if (cmp(upper, norm) <= 0n) {
      proof.push({ left: ser(cell.left), right: ser(cell.right), upper: ser(upper) });
      if (cmp(upper, maximum) > 0n) maximum = upper;
      continue;
    }
    const mid = Q.scale(Q.add(cell.left, cell.right), 1n, 2n),
      lo = [a],
      hi = [b];
    let vals = cell.values;
    while (vals.length > 1) {
      vals = vals.slice(0, -1).map((v, i) => Q.scale(Q.add(v, vals[i + 1]!), 1n, 2n));
      lo.push(vals[0]!);
      hi.push(vals.at(-1)!);
    }
    pending.push(
      { left: mid, right: cell.right, values: hi.reverse() },
      { left: cell.left, right: mid, values: lo },
    );
  }
  const normProved = counterexample === null && pending.length === 0,
    meetsNodes = cmp(maxNode, eps) <= 0n;
  return {
    status: !paritySatisfied
      ? ('parity-mismatch' as const)
      : !meetsNodes
        ? ('node-mismatch' as const)
        : counterexample !== null
          ? ('norm-counterexample' as const)
          : normProved
            ? ('certified' as const)
            : ('norm-cell-budget-exhausted' as const),
    degree,
    coefficients: coeff.map(ser),
    nodeResults: nodeResults.map((x) => ({ ...x, absoluteError: ser(x.absoluteError) })),
    maxNodeError: ser(maxNode),
    paritySatisfied,
    uniformNormProved: normProved,
    uniformNormUpper: normProved ? ser(maximum) : null,
    counterexample,
    cellsExamined: cells,
    cellProof: proof,
    scope:
      'exact-rational-real-polynomial-on-declared-spectrum-and-unit-interval-not-qsp-synthesis' as const,
  };
}
