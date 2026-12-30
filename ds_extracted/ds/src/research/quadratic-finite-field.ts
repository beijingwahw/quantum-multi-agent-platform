export interface QuadraticFiniteFieldRequest {
  readonly prime: number;
  /** Irreducible monic polynomial x² + linear*x + constant over F_p. */
  readonly linear: number;
  readonly constant: number;
}
/** Small exact quadratic extension F_(p²). Elements are encoded as
 * a+p*b for a+b*x, with explicit irreducibility and canonical residues.
 * Supports Hermitian operations without floating point arithmetic. */
export function createQuadraticFiniteField(input: QuadraticFiniteFieldRequest) {
  const r = structuredClone(input),
    p = r.prime,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    prime = (x: number) =>
      safe(x, 2, 31) &&
      !Array.from({ length: Math.max(0, Math.floor(Math.sqrt(x)) - 1) }, (_, i) => i + 2).some(
        (d) => x % d === 0,
      );
  if (!prime(p) || !safe(r.linear, 0, p - 1) || !safe(r.constant, 0, p - 1))
    throw new RangeError('Invalid quadratic finite field polynomial');
  const mod = (a: number) => ((a % p) + p) % p;
  for (let a = 0; a < p; a++)
    if (mod(a * a + r.linear * a + r.constant) === 0)
      throw new RangeError('Quadratic field polynomial is reducible');
  const size = p * p,
    valid = (x: number) => {
      if (!safe(x, 0, size - 1)) throw new RangeError('Invalid canonical quadratic field element');
      return x;
    },
    split = (x: number) => {
      valid(x);
      return [x % p, Math.floor(x / p)] as const;
    },
    encode = (a: number, b: number) => mod(a) + p * mod(b);
  function add(x: number, y: number) {
    const [a, b] = split(x),
      [c, d] = split(y);
    return encode(a + c, b + d);
  }
  function negate(x: number) {
    const [a, b] = split(x);
    return encode(-a, -b);
  }
  function multiply(x: number, y: number) {
    const [a, b] = split(x),
      [c, d] = split(y);
    return encode(a * c - r.constant * b * d, a * d + b * c - r.linear * b * d);
  }
  function power(x: number, exponent: number) {
    valid(x);
    if (!Number.isSafeInteger(exponent) || exponent < 0)
      throw new RangeError('Invalid finite-field exponent');
    let v = x,
      e = exponent,
      result = 1;
    while (e > 0) {
      if (e % 2 === 1) result = multiply(result, v);
      e = Math.floor(e / 2);
      if (e > 0) v = multiply(v, v);
    }
    return result;
  }
  function inverse(x: number) {
    if (valid(x) === 0) throw new RangeError('Zero has no field inverse');
    return power(x, size - 2);
  }
  function conjugate(x: number) {
    return power(x, p);
  }
  function hermitianInnerProduct(x: readonly number[], y: readonly number[]) {
    if (x.length !== y.length) throw new RangeError('Hermitian vector length mismatch');
    return x.reduce((s, a, i) => add(s, multiply(a, conjugate(y[i]!))), 0);
  }
  return {
    prime: p,
    size,
    polynomial: [r.constant, r.linear, 1],
    add,
    negate,
    subtract: (x: number, y: number) => add(x, negate(y)),
    multiply,
    power,
    inverse,
    conjugate,
    hermitianInnerProduct,
  };
}
