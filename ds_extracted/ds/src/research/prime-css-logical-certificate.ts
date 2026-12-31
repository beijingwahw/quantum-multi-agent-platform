import { createHash } from 'node:crypto';
const primes = new Set([2, 3, 5, 7, 11, 13]);
const mod = (x: number, p: number) => ((x % p) + p) % p;
const dot = (a: readonly number[], b: readonly number[], p: number) =>
  a.reduce((s, x, i) => mod(s + x * b[i]!, p), 0);
export interface PrimeCssLogicalCode {
  readonly contextId: string;
  readonly prime: number;
  readonly physicalQudits: number;
  readonly xChecks: ReadonlyArray<readonly number[]>;
  readonly zChecks: ReadonlyArray<readonly number[]>;
  readonly logicalX: ReadonlyArray<readonly number[]>;
  readonly logicalZ: ReadonlyArray<readonly number[]>;
}
export interface PrimeCssDistanceRequest {
  readonly code: PrimeCssLogicalCode;
  readonly maximumWeight: number;
  readonly maxCandidates: number;
}
/** Verify a complete finite-prime CSS basis and dual logical Weyl labels.
 * This is algebraic code-space evidence, not a fault-tolerant circuit proof. */
export function certifyPrimeCssLogicalBasis(input: PrimeCssLogicalCode) {
  const c = structuredClone(input),
    p = c.prime,
    n = c.physicalQudits,
    k = c.logicalX.length;
  if (
    typeof c.contextId !== 'string' ||
    !c.contextId.trim() ||
    c.contextId.length > 256 ||
    !primes.has(p) ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 64 ||
    k < 1 ||
    k > 8 ||
    c.logicalZ.length !== k ||
    c.xChecks.length + c.zChecks.length + k !== n ||
    [...c.xChecks, ...c.zChecks, ...c.logicalX, ...c.logicalZ].some(
      (row) =>
        row.length !== n || Array.from(row).some((x) => !Number.isInteger(x) || x < 0 || x >= p),
    )
  )
    throw new RangeError('Invalid bounded prime CSS logical basis');
  function rank(rows: ReadonlyArray<readonly number[]>) {
    const a = rows.map((row) => [...row]);
    let h = 0;
    for (let col = 0; col < n && h < a.length; col++) {
      const pivot = a.findIndex((row, i) => i >= h && row[col] !== 0);
      if (pivot < 0) continue;
      [a[h], a[pivot]] = [a[pivot]!, a[h]!];
      let inverse = 1;
      while (mod(inverse * a[h]![col]!, p) !== 1) inverse++;
      a[h] = a[h]!.map((x) => mod(x * inverse, p));
      for (let i = h + 1; i < a.length; i++) {
        const f = a[i]![col]!;
        if (f !== 0) a[i] = a[i]!.map((x, j) => mod(x - f * a[h]![j]!, p));
      }
      h++;
    }
    return h;
  }
  if (rank(c.xChecks) !== c.xChecks.length || rank(c.zChecks) !== c.zChecks.length)
    throw new RangeError('CSS stabilizer rows must be independent');
  for (const x of c.xChecks)
    for (const z of c.zChecks)
      if (dot(x, z, p) !== 0) throw new RangeError('CSS stabilizers do not commute');
  for (const x of c.logicalX)
    for (const z of c.zChecks)
      if (dot(x, z, p) !== 0) throw new RangeError('Logical X violates Z stabilizer');
  for (const z of c.logicalZ)
    for (const x of c.xChecks)
      if (dot(x, z, p) !== 0) throw new RangeError('Logical Z violates X stabilizer');
  for (const [i, x] of c.logicalX.entries())
    for (const [j, z] of c.logicalZ.entries())
      if (dot(x, z, p) !== Number(i === j))
        throw new RangeError('Logical Weyl pairings are not dual identity');
  const digest = createHash('sha256').update(JSON.stringify(c)).digest('hex');
  function classify(x: readonly number[], z: readonly number[]) {
    if (
      [x, z].some(
        (v) => v.length !== n || Array.from(v).some((a) => !Number.isInteger(a) || a < 0 || a >= p),
      )
    )
      throw new RangeError('Invalid prime Weyl error');
    return {
      xSyndrome: c.xChecks.map((row) => dot(row, z, p)),
      zSyndrome: c.zChecks.map((row) => dot(row, x, p)),
      logicalX: c.logicalZ.map((row) => dot(row, x, p)),
      logicalZ: c.logicalX.map((row) => dot(row, z, p)),
    };
  }
  return {
    digest,
    prime: p,
    physicalQudits: n,
    logicalQudits: k,
    xRank: c.xChecks.length,
    zRank: c.zChecks.length,
    classify,
    scope: 'finite-prime-css-dual-logical-basis-not-circuit-fault-tolerance' as const,
  };
}
/** A CSS nontrivial normalizer must have a nontrivial pure X or Z
 * component, with weight not greater than the mixed Weyl operator. */
export function certifyPrimeCssDistance(input: PrimeCssDistanceRequest) {
  const r = structuredClone(input),
    basis = certifyPrimeCssLogicalBasis(r.code),
    n = basis.physicalQudits,
    p = basis.prime;
  if (
    !Number.isSafeInteger(r.maximumWeight) ||
    r.maximumWeight < 1 ||
    r.maximumWeight > Math.min(n, 8) ||
    !Number.isSafeInteger(r.maxCandidates) ||
    r.maxCandidates < 1 ||
    r.maxCandidates > 2000000
  )
    throw new RangeError('Invalid bounded prime CSS distance search');
  const zero = Array<number>(n).fill(0),
    v = [...zero];
  let candidates = 0,
    completedWeight = 0;
  const scope =
    'exact-bounded-pure-css-normalizer-distance-search-not-circuit-fault-tolerance' as const;
  class Exhausted extends Error {}
  function visit(weight: number, start: number): { kind: 'X' | 'Z'; vector: number[] } | null {
    if (weight === 0) {
      if (candidates === r.maxCandidates) throw new Exhausted();
      candidates++;
      const x = basis.classify(v, zero);
      if (x.zSyndrome.every((a) => a === 0) && x.logicalX.some((a) => a !== 0))
        return { kind: 'X', vector: [...v] };
      const z = basis.classify(zero, v);
      if (z.xSyndrome.every((a) => a === 0) && z.logicalZ.some((a) => a !== 0))
        return { kind: 'Z', vector: [...v] };
      return null;
    }
    for (let i = start; i <= n - weight; i++)
      for (let a = 1; a < p; a++) {
        v[i] = a;
        const found = visit(weight - 1, i + 1);
        v[i] = 0;
        if (found !== null) return found;
      }
    return null;
  }
  try {
    for (let w = 1; w <= r.maximumWeight; w++) {
      const witness = visit(w, 0);
      if (witness !== null)
        return {
          status: 'certified-exact-distance' as const,
          scope,
          certificate: {
            codeDigest: basis.digest,
            distance: w,
            provenLowerBound: w,
            witness,
            candidates,
          },
        };
      completedWeight = w;
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return {
        status: 'candidate-budget-exhausted' as const,
        scope,
        certificate: {
          codeDigest: basis.digest,
          distance: null,
          provenLowerBound: completedWeight + 1,
          witness: null,
          candidates,
        },
      };
    throw e;
  }
  return {
    status: 'certified-lower-bound' as const,
    scope,
    certificate: {
      codeDigest: basis.digest,
      distance: null,
      provenLowerBound: completedWeight + 1,
      witness: null,
      candidates,
    },
  };
}
