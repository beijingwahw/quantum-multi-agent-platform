import type { SignedRational } from './bounded-complex-rational.js';
/** Bounded fraction-free primitive integer polynomial operations. Positive
 * content reduction preserves Sturm signs and avoids denominator growth. */
export function czzdPrimitiveIntegerPolynomial(maxInputBits: number) {
  if (!Number.isSafeInteger(maxInputBits) || maxInputBits < 1 || maxInputBits > 4096)
    throw new RangeError('Invalid primitive polynomial integer budget');
  const maxIntermediateBits = 4 * maxInputBits + 16,
    abs = (x: bigint) => (x < 0n ? -x : x),
    check = (x: bigint) => {
      if (abs(x).toString(2).length > maxIntermediateBits)
        throw new RangeError('Primitive polynomial intermediate integer budget exceeded');
      return x;
    },
    gcd = (a: bigint, b: bigint) => {
      a = abs(a);
      b = abs(b);
      while (b !== 0n) [a, b] = [b, a % b];
      return a;
    },
    trim = (x: readonly bigint[]) => {
      const p = [...x];
      while (p.at(-1) === 0n) p.pop();
      return p;
    };
  const primitive = (input: readonly bigint[], positiveLeading = false) => {
    const p = trim(input.map(check));
    if (!p.length) return [];
    const content = p.reduce((z, x) => gcd(z, x), 0n),
      sign = positiveLeading && p.at(-1)! < 0n ? -1n : 1n;
    return p.map((x) => check((sign * x) / content));
  };
  function fromRational(input: readonly SignedRational[], positiveLeading = true) {
    const den = input.reduce((z, x) => check((z / gcd(z, x.d)) * x.d), 1n);
    return primitive(
      input.map((x) => check(x.n * (den / x.d))),
      positiveLeading,
    );
  }
  const derivative = (p: readonly bigint[]) =>
    primitive(p.slice(1).map((x, i) => check(x * BigInt(i + 1))));
  function remainder(A: readonly bigint[], B: readonly bigint[]) {
    let a = primitive(A);
    const b = primitive(B);
    if (!b.length) throw new Error('Zero primitive polynomial divisor');
    const lead = b.at(-1)!,
      sign = lead < 0n ? -1n : 1n,
      positive = abs(lead);
    while (a.length >= b.length) {
      const shift = a.length - b.length,
        f = sign * a.at(-1)!,
        r = a.map((x) => check(positive * x));
      for (let i = 0; i < b.length; i++) r[shift + i] = check(r[shift + i]! - f * b[i]!);
      a = primitive(r);
    }
    return a;
  }
  function quotient(A: readonly bigint[], B: readonly bigint[]) {
    const a = trim(A),
      b = trim(B),
      q = Array<bigint>(Math.max(0, a.length - b.length + 1)).fill(0n);
    if (!b.length) throw new Error('Zero primitive polynomial divisor');
    for (let k = q.length - 1; k >= 0; k--) {
      const lead = b.at(-1)!,
        u = a[k + b.length - 1]!;
      if (u % lead !== 0n) throw new Error('Nonintegral primitive exact quotient');
      const f = u / lead;
      q[k] = f;
      for (let i = 0; i < b.length; i++) a[k + i] = check(a[k + i]! - f * b[i]!);
    }
    if (a.some((x) => x !== 0n)) throw new Error('Nonzero primitive exact quotient remainder');
    return primitive(q, true);
  }
  const evaluateSign = (p: readonly bigint[], x: SignedRational) => {
    if (p.length === 0) return 0;
    let n = p.at(-1)!,
      d = 1n;
    for (let i = p.length - 2; i >= 0; i--) {
      d = check(d * x.d);
      n = check(n * x.n + p[i]! * d);
    }
    return n > 0n ? 1 : n < 0n ? -1 : 0;
  };
  const multiply = (x: readonly bigint[], y: readonly bigint[]) => {
    if (!x.length || !y.length) return [];
    const z = Array<bigint>(x.length + y.length - 1).fill(0n);
    for (const [i, a] of x.entries())
      for (const [j, b] of y.entries()) z[i + j] = check(z[i + j]! + a * b);
    return primitive(z);
  };
  const parsePrimitive = (
    x: ReadonlyArray<{ readonly numerator: string; readonly denominator: string }>,
  ) => {
    if (
      x.some(
        (v) =>
          v.denominator !== '1' ||
          typeof v.numerator !== 'string' ||
          v.numerator.length > Math.ceil(maxIntermediateBits / 3) + 2 ||
          !/^(0|-?[1-9][0-9]*)$/.test(v.numerator),
      )
    )
      throw new RangeError('Invalid primitive coefficient');
    return x.map((v) => check(BigInt(v.numerator)));
  };
  return {
    check,
    primitive,
    fromRational,
    derivative,
    remainder,
    quotient,
    evaluateSign,
    multiply,
    parsePrimitive,
    maxIntermediateBits,
  };
}
