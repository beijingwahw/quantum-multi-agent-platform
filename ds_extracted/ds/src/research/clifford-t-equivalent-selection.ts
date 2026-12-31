import { boundedComplexRational, type SignedRational } from './bounded-complex-rational.js';
import {
  certifyExactCliffordTComposite,
  type ExactCliffordTCompositeRequest,
} from './exact-clifford-t-composite.js';
export interface CliffordTEquivalentSelectionRequest {
  readonly logicalQubits: number;
  readonly reference: ExactCliffordTCompositeRequest['operations'];
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly operations: ExactCliffordTCompositeRequest['operations'];
  }>;
  readonly weights: { readonly t: number; readonly ccz: number; readonly clifford: number };
  readonly maxRationalBits: number;
  readonly maxWorkPerCircuit: number;
  readonly maxTotalWork: number;
}
type Q = { r: SignedRational; s: SignedRational };
type Z = { re: Q; im: Q };
/** Compare exact algebraic composites projectively by cross multiplying a
 * nonzero reference pivot, no irrational division. Select only among
 * declared provably equivalent candidates by explicit symbolic cost. */
export function selectEquivalentCliffordTCircuit(r: CliffordTEquivalentSelectionRequest) {
  const q = r.logicalQubits,
    k = 2 ** q;
  const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0 && x <= 1000000;
  if (
    !Number.isSafeInteger(q) ||
    q < 1 ||
    q > 3 ||
    r.candidates.length < 1 ||
    r.candidates.length > 32 ||
    ![r.weights.t, r.weights.ccz, r.weights.clifford].every(nonneg) ||
    !Number.isSafeInteger(r.maxWorkPerCircuit) ||
    r.maxWorkPerCircuit < 1 ||
    r.maxWorkPerCircuit > 10000000 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 100000000
  )
    throw new RangeError('Invalid finite equivalent circuit selection budget');
  const seen = new Set<string>();
  for (const c of r.candidates) {
    if (!c.id || seen.has(c.id)) throw new RangeError('Duplicate/empty circuit candidate');
    seen.add(c.id);
  }
  const reservedWork =
    (r.candidates.length + 1) * r.maxWorkPerCircuit + r.candidates.length * k * k;
  const common = {
    reservedWork,
    scope:
      'finite-declared-algebraically-equivalent-symbolic-candidates-not-global-optimum-or-hardware' as const,
  };
  if (reservedWork > r.maxTotalWork)
    return {
      ...common,
      status: 'total-work-budget-exhausted' as const,
      reference: null,
      selected: null,
      candidates: [],
    };
  const run = (operations: ExactCliffordTCompositeRequest['operations']) =>
    certifyExactCliffordTComposite({
      logicalQubits: q,
      operations,
      maxRationalBits: r.maxRationalBits,
      maxWork: r.maxWorkPerCircuit,
    });
  const reference = run(r.reference);
  if (reference.status !== 'exact-unitary-composite')
    return {
      ...common,
      status: 'reference-not-certified' as const,
      reference,
      selected: null,
      candidates: [],
    };
  const a = boundedComplexRational(r.maxRationalBits);
  type Wire = NonNullable<typeof reference.certificate>['algebraicMatrix'][number][number];
  const fraction = (x: { numerator: string; denominator: string }) =>
    a.f(BigInt(x.numerator), BigInt(x.denominator));
  const decode = (x: Wire): Z => ({
    re: { r: fraction(x.real.rational), s: fraction(x.real.sqrt2) },
    im: { r: fraction(x.imaginary.rational), s: fraction(x.imaginary.sqrt2) },
  });
  const add = (x: Q, y: Q): Q => ({ r: a.add(x.r, y.r), s: a.add(x.s, y.s) });
  const neg = (x: Q): Q => ({ r: a.neg(x.r), s: a.neg(x.s) });
  const mulQ = (x: Q, y: Q): Q => ({
    r: a.add(a.mul(x.r, y.r), a.scale(a.mul(x.s, y.s), 2n)),
    s: a.add(a.mul(x.r, y.s), a.mul(x.s, y.r)),
  });
  const mul = (x: Z, y: Z): Z => ({
    re: add(mulQ(x.re, y.re), neg(mulQ(x.im, y.im))),
    im: add(mulQ(x.re, y.im), mulQ(x.im, y.re)),
  });
  const eqQ = (x: Q, y: Q) => a.sub(x.r, y.r).n === 0n && a.sub(x.s, y.s).n === 0n;
  const eq = (x: Z, y: Z) => eqQ(x.re, y.re) && eqQ(x.im, y.im);
  const zero = (x: Z) => x.re.r.n === 0n && x.re.s.n === 0n && x.im.r.n === 0n && x.im.s.n === 0n;
  const ref = reference.certificate.algebraicMatrix.flat().map(decode),
    pivot = ref.findIndex((x) => !zero(x));
  if (pivot < 0) throw new Error('Unitary reference lacks algebraic pivot');
  const cost = (c: { tCount: number; cczCount: number }, length: number) =>
    c.tCount * r.weights.t +
    c.cczCount * r.weights.ccz +
    (length - c.tCount - c.cczCount) * r.weights.clifford;
  const baselineCost = cost(reference.certificate, r.reference.length);
  const evaluations = [];
  let best: { id: string; symbolicCost: number } | null = null,
    exhausted = false;
  for (const c of r.candidates) {
    const report = run(c.operations);
    if (report.status !== 'exact-unitary-composite') {
      exhausted = true;
      evaluations.push({
        id: c.id,
        status: 'candidate-work-exhausted' as const,
        report,
        equivalent: false,
        symbolicCost: null,
        mismatch: null,
      });
      continue;
    }
    const candidate = report.certificate.algebraicMatrix.flat().map(decode);
    const mismatch = zero(candidate[pivot]!)
      ? pivot
      : candidate.findIndex((x, i) => !eq(mul(x, ref[pivot]!), mul(ref[i]!, candidate[pivot]!)));
    const equivalent = mismatch < 0,
      symbolicCost = cost(report.certificate, c.operations.length);
    evaluations.push({
      id: c.id,
      status: 'candidate-verified' as const,
      report,
      equivalent,
      symbolicCost,
      mismatch: equivalent ? null : { row: Math.floor(mismatch / k), column: mismatch % k },
    });
    if (equivalent && (best === null || symbolicCost < best.symbolicCost))
      best = { id: c.id, symbolicCost };
  }
  // Include the reference as a valid fallback, so equivalence cannot
  // accidentally force accepting a higher-cost candidate.
  const selected =
    best !== null && best.symbolicCost < baselineCost
      ? { ...best, improvement: baselineCost - best.symbolicCost }
      : { id: null, symbolicCost: baselineCost, improvement: 0 };
  return {
    ...common,
    status: exhausted
      ? ('incomplete-candidate-census' as const)
      : ('minimum-symbolic-cost-in-declared-equivalent-family' as const),
    reference,
    baselineCost,
    selected,
    candidates: evaluations,
  };
}
