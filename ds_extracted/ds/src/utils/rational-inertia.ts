/** Exact congruence inertia for a bounded integer symmetric matrix. */
const abs = (v: bigint) => (v < 0n ? -v : v);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) {
    [a, b] = [b, a % b];
  }
  return a;
}
function normalize(m: bigint[][]) {
  let g = 0n;
  for (const r of m) for (const v of r) g = gcd(g, v);
  return g > 1n ? m.map((r) => r.map((v) => v / g)) : m;
}
function swap(m: bigint[][], a: number, b: number) {
  if (a === b) return;
  [m[a], m[b]] = [m[b]!, m[a]!];
  for (const r of m) [r[a], r[b]] = [r[b]!, r[a]!];
}
export function integerSymmetricInertia(input: ReadonlyArray<readonly bigint[]>) {
  const n = input.length;
  if (
    n < 1 ||
    n > 8 ||
    input.some(
      (r) =>
        r.length !== n || r.some((v) => typeof v !== 'bigint' || abs(v).toString(2).length > 128),
    )
  )
    throw new RangeError('Invalid bounded integer symmetric matrix');
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++)
      if (input[i]![j] !== input[j]![i]) throw new RangeError('Asymmetric matrix');
  let m = input.map((r) => [...r]),
    negative = 0,
    positive = 0,
    zero = 0;
  while (m.length) {
    m = normalize(m);
    const pivot = m.findIndex((r, i) => r[i] !== 0n);
    if (pivot >= 0) {
      swap(m, 0, pivot);
      const p = m[0]![0]!,
        sign = p > 0n ? 1n : -1n;
      if (p > 0n) positive++;
      else negative++;
      const row = m[0]!.slice(1);
      m = m.slice(1).map((r, i) => r.slice(1).map((v, j) => abs(p) * v - sign * row[i]! * row[j]!));
      continue;
    }
    // A zero diagonal with a nonzero off-diagonal supplies an invertible
    // 2x2 pivot with one positive and one negative eigenvalue.
    let a = -1,
      b = -1;
    for (let i = 0; i < m.length && a < 0; i++)
      for (let j = 0; j < i; j++)
        if (m[i]![j] !== 0n) {
          a = j;
          b = i;
          break;
        }
    if (a < 0) {
      zero += m.length;
      break;
    }
    swap(m, 0, a);
    swap(m, 1, b);
    const c = m[0]![1]!,
      sign = c > 0n ? 1n : -1n,
      x = m[0]!.slice(2),
      y = m[1]!.slice(2);
    positive++;
    negative++;
    m = m
      .slice(2)
      .map((r, i) => r.slice(2).map((v, j) => abs(c) * v - sign * (x[i]! * y[j]! + y[i]! * x[j]!)));
  }
  return { negative, zero, positive };
}
export const SPECTRAL_INTERVAL_SCALE = 1n << 40n;
/** Exact ascending eigenvalue brackets in units of 2^-40 of the integer
 * matrix, using shift inertia and Gershgorin initialization. Equality at a
 * pivot is counted exactly, even for repeated or zero eigenvalues. */
export function integerSymmetricEigenvalueIntervals(a: ReadonlyArray<readonly bigint[]>) {
  // Validate square, symmetric, integer and bounded input before finding radius.
  integerSymmetricInertia(a);
  const scale = SPECTRAL_INTERVAL_SCALE;
  const radius = a.reduce((r, row) => {
    const s = row.reduce((x, v) => x + abs(v), 0n);
    return s > r ? s : r;
  }, 0n);
  // Bound shifted matrix values below input limit for the inertia routine.
  if (radius.toString(2).length > 80)
    throw new RangeError('Spectral scale outside bounded interval model');
  const cache = new Map<bigint, ReturnType<typeof integerSymmetricInertia>>();
  function inertiaAt(x: bigint) {
    let result = cache.get(x);
    if (!result) {
      result = integerSymmetricInertia(
        a.map((row, i) => row.map((v, j) => v * scale - (i === j ? x : 0n))),
      );
      cache.set(x, result);
    }
    return result;
  }
  const result = [];
  for (let k = 0; k < a.length; k++) {
    let lo = -radius * scale,
      hi = radius * scale;
    while (hi - lo > 1n) {
      const mid = lo + (hi - lo) / 2n,
        c = inertiaAt(mid);
      if (k >= c.negative && k < c.negative + c.zero) {
        lo = hi = mid;
        break;
      }
      if (k < c.negative) hi = mid;
      else lo = mid;
    }
    result.push({ lower: lo, upper: hi });
  }
  return result;
}
