import { createHash } from 'node:crypto';
import type {
  compileCssFiniteJointFaultDistribution,
  CssFiniteJointFaultDistributionRequest,
} from './css-finite-joint-fault-distribution.js';
export type CssFiniteJointFaultDistributionReport = ReturnType<
  typeof compileCssFiniteJointFaultDistribution
>;
const mask = (s: string) => Array.from(s).reduce((a, b, i) => a | (b === '1' ? 1 << i : 0), 0);
const parity = (x: number) => {
  let p = 0;
  while (x) {
    x &= x - 1;
    p ^= 1;
  }
  return p;
};
/** Independent full Boolean character census. The XOR convolution's
 * character coefficient must equal the product of the original categorical
 * location coefficients. Equality of every character uniquely binds the
 * complete joint distribution without repeating the convolution. */
export function verifyCssFiniteJointFaultDistribution(
  input: CssFiniteJointFaultDistributionRequest,
  claimed: CssFiniteJointFaultDistributionReport,
  maxWalshWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-full-joint-fault-Boolean-character-product-replay' as const,
    n = r.qubits,
    m = r.checks;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (s: string, len: number) =>
      typeof s === 'string' && s.length === len && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 12) ||
    !safe(m, 1, 12) ||
    !safe(r.locations.length, 1, 128) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxStates, 1, 200000) ||
    !safe(maxWalshWork, 1, 20_000_000)
  )
    throw new RangeError('Invalid joint fault character replay bounds');
  if (p.certificate === null)
    return { status: 'claimed-distribution-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const digest = createHash('sha256')
    .update(JSON.stringify([n, m, r.locations]))
    .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.qubits !== n ||
    c.checks !== m ||
    c.locations !== r.locations.length ||
    c.atoms.length > r.maxStates ||
    c.transitions > r.maxTransitions
  )
    return mismatch('original joint fault model identity');
  const integer = (s: string) => {
    if (
      typeof s !== 'string' ||
      s.length > Math.ceil(r.maxIntegerBits / 3) + 1 ||
      !/^(0|[1-9][0-9]*)$/.test(s)
    )
      throw new RangeError('Invalid original joint fault integer');
    const x = BigInt(s);
    if (x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Joint fault integer bound exceeded');
    return x;
  };
  const ids = new Set<string>();
  let den = 1n;
  const locations = r.locations.map((l) => {
    if (
      typeof l.id !== 'string' ||
      !l.id.trim() ||
      l.id.length > 256 ||
      ids.has(l.id) ||
      !safe(l.outcomes.length, 1, 1024)
    )
      throw new RangeError('Invalid original fault locations');
    ids.add(l.id);
    const d = integer(l.denominator);
    if (d === 0n) throw new RangeError('Zero joint denominator');
    const atoms = l.outcomes.map((x) => {
      if (!valid(x.data, n) || !valid(x.syndrome, m))
        throw new RangeError('Invalid original joint outcome');
      return { mask: mask(x.data) | (mask(x.syndrome) << n), weight: integer(x.numerator) };
    });
    if (atoms.reduce((s, x) => s + x.weight, 0n) !== d)
      throw new RangeError('Original fault category not normalized');
    den *= d;
    return atoms;
  });
  if (den.toString(2).length > r.maxIntegerBits)
    return { status: 'character-arithmetic-budget-exhausted' as const, scope, certificate: null };
  if (c.denominator !== den.toString()) return mismatch('false joint denominator');
  const seen = new Set<number>(),
    atoms = [];
  for (const x of c.atoms) {
    if (!valid(x.data, n) || !valid(x.syndrome, m))
      return mismatch('invalid joint atom dimensions');
    const key = mask(x.data) | (mask(x.syndrome) << n),
      weight = integer(x.numerator);
    if (seen.has(key) || weight === 0n) return mismatch('duplicate or zero joint atom');
    seen.add(key);
    atoms.push({ mask: key, weight });
  }
  if (atoms.reduce((s, x) => s + x.weight, 0n) !== den)
    return mismatch('false joint distribution normalization');
  const size = 2 ** (n + m),
    work = size * (atoms.length + locations.reduce((s, x) => s + x.length + 1, 0));
  if (work > maxWalshWork)
    return { status: 'character-replay-work-exhausted' as const, scope, certificate: null };
  for (let character = 0; character < size; character++) {
    let expected = 1n;
    for (const l of locations)
      expected *= l.reduce((s, x) => s + (parity(character & x.mask) ? -x.weight : x.weight), 0n);
    const actual = atoms.reduce(
      (s, x) => s + (parity(character & x.mask) ? -x.weight : x.weight),
      0n,
    );
    if (actual !== expected) return mismatch('joint Boolean character product mismatch');
  }
  return {
    status: 'verified-exact' as const,
    scope,
    certificate: {
      modelDigest: digest,
      characters: size,
      atoms: atoms.length,
      walshWork: work,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
