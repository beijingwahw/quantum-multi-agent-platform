import { integerSymmetricInertia } from '../utils/rational-inertia.js';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
/** Exact alpha=2 one-body Petz divergence and Renyi-entropy difference
 * (arXiv:2612.45422v1 Eq. 8-14), number-conserving fermionic correlations
 * under local parity superselection. The log-ratio witnesses are exact;
 * this does not give the full many-body entanglement of an arbitrary state.
 */
export interface FermionicCorrelationRequest {
  readonly denominator: number;
  readonly real: ReadonlyArray<readonly number[]>;
  readonly imaginary: ReadonlyArray<readonly number[]>;
  readonly subsystemA: readonly number[];
  readonly maxIntegerBits: number;
  readonly assumption: 'number-conserving-local-parity-superselection';
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
export function certifyFermionicCorrelationEntanglement(r: FermionicCorrelationRequest) {
  const n = r.real.length,
    d = r.denominator,
    assumption: unknown = r.assumption;
  if (
    assumption !== 'number-conserving-local-parity-superselection' ||
    !int(n, 2, 4) ||
    !int(d, 1, 1_000_000_000) ||
    r.imaginary.length !== n ||
    r.real.some((row) => row.length !== n || row.some((v) => !int(v, -d, d))) ||
    r.imaginary.some((row) => row.length !== n || row.some((v) => !int(v, -d, d))) ||
    !int(r.subsystemA.length, 1, n - 1) ||
    new Set(r.subsystemA).size !== r.subsystemA.length ||
    r.subsystemA.some((i) => !int(i, 0, n - 1))
  )
    throw new RangeError('Invalid bounded number-conserving correlation model');
  const D = BigInt(d),
    A = new Set(r.subsystemA),
    size = 2 * n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (r.real[i]![j] !== r.real[j]![i] || r.imaginary[i]![j] !== -r.imaginary[j]![i]!)
        throw new RangeError('Non-Hermitian fermionic correlation');
    }
  // Realification [Re C,-Im C; Im C,Re C] preserves PSD and doubles
  // each spectral multiplicity. It also permits exact integer inertia.
  const lift = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_, j) => {
      if ((i < n && j < n) || (i >= n && j >= n)) return BigInt(r.real[i % n]![j % n]!);
      return BigInt(r.imaginary[i % n]![j % n]!) * (i < n ? -1n : 1n);
    }),
  );
  const complement = (m: ReadonlyArray<readonly bigint[]>) =>
    m.map((row, i) => row.map((v, j) => (i === j ? D : 0n) - v));
  const cInertia = integerSymmetricInertia(lift),
    hInertia = integerSymmetricInertia(complement(lift));
  if (cInertia.negative !== 0 || hInertia.negative !== 0)
    throw new RangeError('Correlation must satisfy 0 <= C <= I');
  const pinched = lift.map((row, i) => row.map((v, j) => (A.has(i % n) === A.has(j % n) ? v : 0n)));
  const E = lift.map((row, i) => row.map((v, j) => v - pinched[i]![j]!));
  let cross = 0n,
    trace = 0n,
    squares = 0n;
  for (let i = 0; i < n; i++) {
    trace += BigInt(r.real[i]![i]!);
    for (let j = 0; j < n; j++) {
      const s = BigInt(r.real[i]![j]!) ** 2n + BigInt(r.imaginary[i]![j]!) ** 2n;
      squares += s;
      if (A.has(i) && !A.has(j)) cross += s;
    }
  }
  const total = BigInt(n) * D * D - 2n * D * trace + 2n * squares,
    decoupled = total - 4n * cross;
  const { f, add, sub, mul, scale } = boundedComplexRational(r.maxIntegerBits);
  // Exact quadratic sum Tr(E^T M^+ E) on the supported subspace. A zero
  // Schur pivot must have zero row and RHS, as physical PSD implies.
  // No numerical inverse or regularization silently removes singular modes.
  function energy(raw: ReadonlyArray<readonly bigint[]>): SignedRational {
    const m = raw.map((row) => row.map((v) => f(v))),
      rhs = E.map((row) => row.map((v) => f(v)));
    let out = f(0n);
    const div = (a: SignedRational, b: SignedRational) => f(a.n * b.d, a.d * b.n);
    for (let k = 0; k < size; k++) {
      const pivot = m[k]![k]!;
      if (pivot.n === 0n) {
        if (m[k]!.slice(k).some((v) => v.n !== 0n) || rhs[k]!.some((v) => v.n !== 0n))
          throw new Error('Correlation pinching support invariant');
        continue;
      }
      if (pivot.n < 0n) throw new Error('Nonpositive correlation pinching pivot');
      for (const v of rhs[k]!) out = add(out, div(mul(v, v), pivot));
      for (let i = k + 1; i < size; i++) {
        const ratio = div(m[i]![k]!, pivot);
        for (let j = k + 1; j < size; j++) m[i]![j] = sub(m[i]![j]!, mul(ratio, m[k]![j]!));
        for (let j = 0; j < size; j++) rhs[i]![j] = sub(rhs[i]![j]!, mul(ratio, rhs[k]![j]!));
      }
    }
    return out;
  }
  const petz = add(
    f(1n),
    scale(add(energy(pinched), energy(complement(pinched))), 1n, 2n * BigInt(n) * D),
  );
  if (
    petz.n < petz.d ||
    decoupled <= 0n ||
    total < decoupled ||
    (cross === 0n) !== (petz.n === petz.d)
  )
    throw new Error('Fermionic indicator positivity invariant');
  return {
    entanglementCertified: cross > 0n,
    zeroCrossBlockDoesNotProveSeparability: true as const,
    crossBlockFrobeniusSquared: serializeSignedRational(f(cross, D * D)),
    expOneBodyRenyi2Difference: serializeSignedRational(f(total, decoupled)),
    expOneBodyPetzDivergence2: serializeSignedRational(petz),
    occupationInertia: {
      occupiedPositive: cInertia.positive / 2,
      zero: cInertia.zero / 2,
      fullyOccupied: hInertia.zero / 2,
    },
    scope:
      'declared-physical-number-conserving-correlation-under-local-parity-superselection' as const,
  };
}
