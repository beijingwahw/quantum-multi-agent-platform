export interface BinaryExtensionFieldRequest {
  readonly degree: number;
  /** Monic binary polynomial encoded by its bit coefficients. */
  readonly modulus: number;
}
/** Exact GF(2^m), with polynomial irreducibility verified by trial
 * division of every monic factor through degree floor(m/2).
 * Bit-polynomial representation enables compact GF(16)/GF(64) codes. */
export function createBinaryExtensionField(input: BinaryExtensionFieldRequest) {
  const r = structuredClone(input),
    m = r.degree;
  if (
    !Number.isSafeInteger(m) ||
    m < 2 ||
    m > 8 ||
    !Number.isSafeInteger(r.modulus) ||
    r.modulus < 2 ** m ||
    r.modulus >= 2 ** (m + 1)
  )
    throw new RangeError('Invalid binary finite-field modulus');
  const degree = (x: number) => 31 - Math.clz32(x),
    remainder = (a: number, d: number) => {
      while (a !== 0 && degree(a) >= degree(d)) a ^= d << (degree(a) - degree(d));
      return a;
    };
  for (let k = 1; k <= Math.floor(m / 2); k++)
    for (let d = 2 ** k; d < 2 ** (k + 1); d++)
      if (remainder(r.modulus, d) === 0) throw new RangeError('Binary field modulus is reducible');
  const size = 2 ** m,
    mask = size - 1,
    valid = (x: number) => {
      if (!Number.isSafeInteger(x) || x < 0 || x >= size)
        throw new RangeError('Invalid binary finite-field element');
      return x;
    };
  function add(x: number, y: number) {
    return valid(x) ^ valid(y);
  }
  function multiply(x: number, y: number) {
    let a = valid(x),
      b = valid(y),
      v = 0;
    while (b !== 0) {
      if (b & 1) v ^= a;
      b >>>= 1;
      a <<= 1;
      if (a & size) a ^= r.modulus;
    }
    return v & mask;
  }
  function power(x: number, e: number) {
    let a = valid(x),
      v = 1;
    if (!Number.isSafeInteger(e) || e < 0) throw new RangeError('Invalid field exponent');
    while (e > 0) {
      if (e % 2 === 1) v = multiply(v, a);
      e = Math.floor(e / 2);
      if (e > 0) a = multiply(a, a);
    }
    return v;
  }
  function inverse(x: number) {
    if (valid(x) === 0) throw new RangeError('Zero has no inverse');
    return power(x, size - 2);
  }
  function primitive(x: number) {
    if (valid(x) === 0) return false;
    const seen = new Set<number>();
    let a = 1;
    for (let i = 0; i < size - 1; i++) {
      if (seen.has(a)) return false;
      seen.add(a);
      a = multiply(a, x);
    }
    return a === 1 && seen.size === size - 1;
  }
  const conjugate = (x: number) => {
    if (m % 2 !== 0) throw new RangeError('Hermitian conjugation requires even extension degree');
    return power(x, 2 ** (m / 2));
  };
  function hermitianInnerProduct(x: readonly number[], y: readonly number[]) {
    if (x.length !== y.length) throw new RangeError('Hermitian vector length mismatch');
    return x.reduce((s, a, i) => s ^ multiply(a, conjugate(y[i]!)), 0);
  }
  return {
    degree: m,
    size,
    modulus: r.modulus,
    add,
    subtract: add,
    multiply,
    power,
    inverse,
    primitive,
    conjugate,
    hermitianInnerProduct,
  };
}
