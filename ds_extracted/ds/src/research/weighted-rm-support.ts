/** Exponent-weighted Reed-Muller support and rank certificate,
 * arXiv:2612.47101v1 Lemma 1 and §§III.2–3. The polynomial degree
 * certificate is exact; it does not prove distance after puncturing. */
const primeSet = new Set([5, 7, 11, 13, 17, 19, 23]);
const mod = (v: number, p: number) => ((v % p) + p) % p;
export interface WeightedRmSupportRequest {
  readonly prime: number;
  readonly variables: number;
  readonly rmDegree: number;
  readonly weightTerms: ReadonlyArray<{
    readonly powers: readonly number[];
    readonly coefficient: number;
  }>;
  readonly maxWork: number;
}
function monomials(p: number, m: number, degree: number) {
  const result: number[][] = [];
  function visit(prefix: number[], remaining: number) {
    if (prefix.length === m) {
      result.push(prefix);
      return;
    }
    for (let e = 0; e <= Math.min(p - 1, remaining); e++) {
      visit([...prefix, e], remaining - e);
      if (result.length > 512) throw new RangeError('RM monomial budget exceeded');
    }
  }
  visit([], degree);
  return result;
}
export function certifyWeightedRmSupport(r: WeightedRmSupportRequest) {
  const p = r.prime,
    m = r.variables;
  if (
    !primeSet.has(p) ||
    !Number.isSafeInteger(m) ||
    m < 1 ||
    m > 5 ||
    p ** m > 10000 ||
    !Number.isSafeInteger(r.rmDegree) ||
    r.rmDegree < 0 ||
    r.rmDegree > m * (p - 1) ||
    r.weightTerms.length < 1 ||
    r.weightTerms.length > 256 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 250_000_000
  )
    throw new RangeError('Invalid bounded weighted RM support request');
  const terms = new Map<string, { powers: readonly number[]; coefficient: number }>();
  for (const t of r.weightTerms) {
    if (
      t.powers.length !== m ||
      Array.from(t.powers).some((e) => !Number.isSafeInteger(e) || e < 0 || e >= p) ||
      !Number.isSafeInteger(t.coefficient) ||
      Math.abs(t.coefficient) > 1_000_000
    )
      throw new RangeError('Invalid reduced exponent weight polynomial');
    const key = t.powers.join(',');
    terms.set(key, {
      powers: t.powers,
      coefficient: mod((terms.get(key)?.coefficient ?? 0) + t.coefficient, p),
    });
  }
  const polynomial = [...terms.values()].filter((t) => t.coefficient !== 0);
  const weightDegree = polynomial.reduce(
    (d, t) =>
      Math.max(
        d,
        t.powers.reduce((s, e) => s + e, 0),
      ),
    0,
  );
  const degreeCap = m * (p - 1) - 1 - 3 * r.rmDegree;
  if (polynomial.length === 0 || weightDegree > degreeCap)
    throw new RangeError('Weight fails nonzero degree certificate for triorthogonality');
  const basis = monomials(p, m, r.rmDegree);
  const powers = Array.from({ length: p }, (_, x) => {
    const row = [1];
    for (let j = 1; j < p; j++) row.push((row[j - 1]! * x) % p);
    return row;
  });
  let work = 0;
  function charge(n: number) {
    work += n;
    if (work > r.maxWork) throw new RangeError('Weighted RM exact work budget exceeded');
  }
  function evalMonomial(x: readonly number[], e: readonly number[]) {
    charge(m);
    return e.reduce((v, t, i) => (v * powers[x[i]!]![t]!) % p, 1);
  }
  const cube = new Set(Array.from({ length: p - 1 }, (_, i) => (i + 1) ** 3 % p));
  const support: number[][] = [],
    output: number[][] = [],
    histogram = new Array<number>(p).fill(0);
  for (let i = 0; i < p ** m; i++) {
    const point = Array.from({ length: m }, (_, j) => Math.floor(i / p ** j) % p);
    const weight = polynomial.reduce(
      (s, t) => (s + t.coefficient * evalMonomial(point, t.powers)) % p,
      0,
    );
    histogram[weight]!++;
    if (weight !== 0) {
      support.push(point);
      if (cube.has(weight)) output.push(point);
    }
  }
  function rank(points: ReadonlyArray<readonly number[]>) {
    if (points.length === 0) return 0;
    const pivots = new Map<number, Uint8Array>(),
      inverse = Array.from({ length: p }, (_, v) => {
        if (v === 0) return 0;
        let x = 1;
        while ((v * x) % p !== 1) x++;
        return x;
      });
    for (const e of basis) {
      const row = Uint8Array.from(points, (x) => evalMonomial(x, e));
      for (let j = 0; j < row.length; j++) {
        const a = row[j]!;
        if (a === 0) continue;
        const prior = pivots.get(j);
        charge(row.length - j);
        if (prior) {
          for (let k = j; k < row.length; k++) row[k] = mod(row[k]! - a * prior[k]!, p);
        } else {
          const inv = inverse[a]!;
          for (let k = j; k < row.length; k++) row[k] = (row[k]! * inv) % p;
          pivots.set(j, row);
          break;
        }
      }
    }
    return pivots.size;
  }
  const fullRank = rank(support),
    outputRank = rank(output);
  const exponentValues = histogram.flatMap((count, x) => (x !== 0 && count > 0 ? [x] : []));
  const rawClasses: number[] = [];
  for (const x of exponentValues)
    if (!rawClasses.some((y) => [...cube].some((c) => (y * c) % p === x))) rawClasses.push(x);
  return {
    prime: p,
    gridPoints: p ** m,
    rmMonomials: basis.length,
    weightDegree,
    degreeCap,
    supportPoints: support.length,
    outputClassPoints: output.length,
    fullRank,
    outputRank,
    exponentHistogram: histogram,
    rawMagicStateTypes: rawClasses.length,
    work,
    scope:
      'exact-weighted-RM-degree-support-rank-not-punctured-distance-or-factory-threshold' as const,
  };
}
