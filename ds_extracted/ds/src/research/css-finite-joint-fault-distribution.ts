import { createHash } from 'node:crypto';
export interface CssFiniteJointFaultDistributionRequest {
  readonly qubits: number;
  readonly checks: number;
  readonly locations: ReadonlyArray<{
    readonly id: string;
    readonly denominator: string;
    readonly outcomes: ReadonlyArray<{
      readonly data: string;
      readonly syndrome: string;
      readonly numerator: string;
    }>;
  }>;
  readonly maxIntegerBits: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
}
const mask = (s: string) => Array.from(s).reduce((a, b, i) => a | (b === '1' ? 1 << i : 0), 0);
const bits = (x: number, n: number) =>
  Array.from({ length: n }, (_, i) => ((x & (1 << i)) !== 0 ? '1' : '0')).join('');
function prepareJointFaultLocations(input: CssFiniteJointFaultDistributionRequest) {
  const r = structuredClone(input),
    n = r.qubits,
    m = r.checks;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
    valid = (s: string, len: number) =>
      typeof s === 'string' && s.length === len && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 12) ||
    !safe(m, 1, 12) ||
    !safe(r.locations.length, 1, 128) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxStates, 1, 200000) ||
    !safe(r.maxTransitions, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded joint fault distribution request');
  const integer = (s: string) => {
    if (
      typeof s !== 'string' ||
      s.length > Math.ceil(r.maxIntegerBits / 3) + 1 ||
      !/^(0|[1-9][0-9]*)$/.test(s)
    )
      throw new RangeError('Invalid joint location integer mass');
    const x = BigInt(s);
    if (x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Joint location integer bound exceeded');
    return x;
  };
  const ids = new Set<string>(),
    locations = r.locations.map((l) => {
      if (
        typeof l.id !== 'string' ||
        !l.id.trim() ||
        l.id.length > 256 ||
        ids.has(l.id) ||
        !safe(l.outcomes.length, 1, 1024)
      )
        throw new RangeError('Invalid duplicate joint fault location');
      ids.add(l.id);
      const den = integer(l.denominator),
        atoms = new Map<number, bigint>();
      if (den === 0n) throw new RangeError('Zero joint fault denominator');
      for (const x of l.outcomes) {
        if (!valid(x.data, n) || !valid(x.syndrome, m))
          throw new RangeError('Invalid joint fault outcome dimensions');
        const key = mask(x.data) | (mask(x.syndrome) << n),
          w = integer(x.numerator);
        atoms.set(key, (atoms.get(key) ?? 0n) + w);
      }
      if ([...atoms.values()].reduce((a, b) => a + b, 0n) !== den)
        throw new RangeError('Categorical joint fault location mass not normalized');
      return { den, atoms: [...atoms].filter(([, w]) => w > 0n) };
    });
  return { r, n, m, locations };
}

/** Independently declared categorical circuit-location outcomes may couple
 * data and syndrome flips. Convolve complete joint atoms by XOR, never
 * replace their joint law with independent data/readout marginals. */
export function compileCssFiniteJointFaultDistribution(
  input: CssFiniteJointFaultDistributionRequest,
) {
  const { r, n, m, locations } = prepareJointFaultLocations(input),
    scope = 'exact-finite-independent-categorical-locations-joint-data-syndrome-XOR-law' as const;
  let den = 1n,
    states = new Map<number, bigint>([[0, 1n]]),
    work = 0;
  class Exhausted extends Error {}
  const check = (x: bigint) => {
    if (x.toString(2).length > r.maxIntegerBits) throw new Exhausted();
    return x;
  };
  try {
    for (const l of locations) {
      const next = new Map<number, bigint>();
      den = check(den * l.den);
      for (const [a, x] of states)
        for (const [b, y] of l.atoms) {
          if (work === r.maxTransitions) throw new Exhausted();
          work++;
          const k = a ^ b;
          if (!next.has(k) && next.size === r.maxStates) throw new Exhausted();
          next.set(k, check((next.get(k) ?? 0n) + check(x * y)));
        }
      if ([...next.values()].reduce((a, b) => a + b, 0n) !== den)
        throw new Error('Joint fault location convolution normalization failure');
      states = next;
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'joint-distribution-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
  const dataMask = (1 << n) - 1;
  return {
    status: 'compiled-exact' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([n, m, r.locations]))
        .digest('hex'),
      qubits: n,
      checks: m,
      locations: r.locations.length,
      denominator: den.toString(),
      atoms: [...states]
        .sort((a, b) => a[0] - b[0])
        .map(([key, w]) => ({
          data: bits(key & dataMask, n),
          syndrome: bits(key >> n, m),
          numerator: w.toString(),
        })),
      transitions: work,
      familyThresholdClaimAllowed: false as const,
    },
  };
}

/** Identical exact categorical distributions define repeated commuting XOR
 * convolutions. Group them by canonical integer atom population and use
 * binary exponentiation; the original location identities remain in the
 * model digest. Work is actual pair transitions, not an assumed speedup. */
export function compileCssFiniteJointFaultDistributionGrouped(
  input: CssFiniteJointFaultDistributionRequest,
) {
  const { r, n, m, locations } = prepareJointFaultLocations(input),
    scope = 'exact-finite-independent-categorical-locations-joint-data-syndrome-XOR-law' as const;
  type State = { den: bigint; atoms: Map<number, bigint> };
  const groups = new Map<string, { count: number; state: State }>();
  for (const l of locations) {
    const atoms = [...l.atoms].sort((a, b) => a[0] - b[0]),
      key = JSON.stringify([l.den.toString(), atoms.map(([i, w]) => [i, w.toString()])]),
      old = groups.get(key);
    if (old) old.count++;
    else groups.set(key, { count: 1, state: { den: l.den, atoms: new Map(atoms) } });
  }
  let work = 0;
  class Exhausted extends Error {}
  const check = (x: bigint) => {
    if (x.toString(2).length > r.maxIntegerBits) throw new Exhausted();
    return x;
  };
  const identity = (): State => ({ den: 1n, atoms: new Map([[0, 1n]]) });
  function convolve(a: State, b: State): State {
    const den = check(a.den * b.den),
      atoms = new Map<number, bigint>();
    for (const [i, x] of a.atoms)
      for (const [j, y] of b.atoms) {
        if (work === r.maxTransitions) throw new Exhausted();
        work++;
        const k = i ^ j;
        if (!atoms.has(k) && atoms.size === r.maxStates) throw new Exhausted();
        atoms.set(k, check((atoms.get(k) ?? 0n) + check(x * y)));
      }
    if ([...atoms.values()].reduce((s, w) => s + w, 0n) !== den)
      throw new Error('Grouped joint convolution normalization mismatch');
    return { den, atoms };
  }
  let result = identity();
  try {
    for (const g of groups.values()) {
      if (g.state.atoms.size > r.maxStates) throw new Exhausted();
      let k = g.count,
        power = g.state,
        product = identity();
      while (k > 0) {
        if (k % 2 === 1) product = convolve(product, power);
        k = Math.floor(k / 2);
        if (k > 0) power = convolve(power, power);
      }
      result = convolve(result, product);
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'joint-distribution-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
  const dataMask = (1 << n) - 1;
  return {
    status: 'compiled-exact' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([n, m, r.locations]))
        .digest('hex'),
      qubits: n,
      checks: m,
      locations: r.locations.length,
      denominator: result.den.toString(),
      atoms: [...result.atoms]
        .sort((a, b) => a[0] - b[0])
        .map(([key, w]) => ({
          data: bits(key & dataMask, n),
          syndrome: bits(key >> n, m),
          numerator: w.toString(),
        })),
      transitions: work,
      distinctDistributionGroups: groups.size,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
