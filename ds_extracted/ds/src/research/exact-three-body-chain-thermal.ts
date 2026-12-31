import { createHash } from 'node:crypto';
import {
  parseChainSpinInteger,
  solveExactThreeBodyChainGround,
  type ExactThreeBodyChainGroundRequest,
  type ChainSpinInteger,
} from './exact-three-body-chain-ground.js';
import { verifyExactThreeBodyChainGround } from './exact-three-body-chain-ground-replay.js';
export interface ExactThreeBodyChainThermalRequest {
  readonly chain: ExactThreeBodyChainGroundRequest;
  /** q is declared exact Boltzmann base, proportional weights q^H. */
  readonly boltzmannBase: { readonly numerator: number; readonly denominator: number };
  /** Prior weights for spin -1 and +1, respectively. */
  readonly biasPriorWeights: ReadonlyArray<readonly [number, number]>;
  readonly exactRanks: readonly ChainSpinInteger[];
  readonly maximumLocalEnergyRange: number;
  readonly maximumIntegerBits: number;
  readonly maximumWork: number;
}
/** Exact finite rational-base thermal chain: integer common-scaled
 * local weights, suffix partition and first moment; declared rank
 * unranking into the exact weighted lexicographic distribution.
 * No claim that ranks are independently uniform or that q matches an
 * actual quantum circuit temperature. */
export function evaluateExactThreeBodyChainThermal(input: ExactThreeBodyChainThermalRequest) {
  const r = structuredClone(input),
    scope = 'exact-declared-rational-base-three-body-chain-thermal-weighted-unranking' as const,
    n = r.chain.fields.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 10000) ||
    r.biasPriorWeights.length !== n ||
    r.biasPriorWeights.some(
      (x) => !Object.is(x.length, 2) || x.some((v) => !safe(v, 0, 1000000000)) || x[0] + x[1] === 0,
    ) ||
    !safe(r.boltzmannBase.numerator, 1, 1000000000) ||
    !safe(r.boltzmannBase.denominator, r.boltzmannBase.numerator, 1000000000) ||
    !safe(r.maximumLocalEnergyRange, 0, 4096) ||
    !safe(r.maximumIntegerBits, 1, 262144) ||
    !safe(r.exactRanks.length, 0, 10000) ||
    !safe(r.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid exact declared thermal-chain population or bounds');
  const work =
    n * (32 + 8 * Math.max(1, Math.ceil(Math.log2(r.maximumLocalEnergyRange + 1)))) +
    n * r.exactRanks.length * 6;
  if (work > r.maximumWork)
    return { status: 'three-body-chain-thermal-work-withheld' as const, scope, certificate: null };
  const ground = solveExactThreeBodyChainGround(r.chain),
    groundReplay = verifyExactThreeBodyChainGround(r.chain, ground);
  if (!groundReplay.certificate)
    return {
      status: 'three-body-chain-thermal-original-ground-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const h = r.chain.fields.map(parseChainSpinInteger),
    j = r.chain.nearestCouplings.map(parseChainSpinInteger),
    l = r.chain.nextNearestCouplings.map(parseChainSpinInteger),
    k = r.chain.tripletCouplings.map(parseChainSpinInteger),
    sgn = (b: number) => (b === 0 ? -1n : 1n),
    energy = (i: number, state: number, b: number) => {
      const s = sgn(b),
        y = sgn(state & 1),
        x = sgn((state >> 1) & 1);
      return (
        h[i]! * s +
        (i > 0 ? j[i - 1]! * y * s : 0n) +
        (i > 1 ? l[i - 2]! * x * s + k[i - 2]! * x * y * s : 0n)
      );
    },
    states = (i: number) => (i === 0 ? [-1] : i === 1 ? [0, 1] : [0, 1, 2, 3]),
    next = (i: number, state: number, b: number) => (i === 0 ? b : ((state & 1) << 1) | b),
    check = (x: bigint) => {
      if ((x < 0n ? -x : x).toString(2).length > r.maximumIntegerBits)
        throw new RangeError('Declared thermal integer bit budget exceeded');
      return x;
    },
    multiply = (a: bigint, b: bigint) => check(a * b),
    power = (x: bigint, n: number) => {
      let y = 1n,
        z = x;
      while (n > 0) {
        if (n % 2) y = multiply(y, z);
        n = Math.floor(n / 2);
        if (n) z = multiply(z, z);
      }
      return y;
    };
  type Entry = { state: number; bit: number; e: bigint; w: bigint };
  const tables: Array<{ shift: bigint; range: number; entries: Map<number, Entry[]> }> = [];
  for (let i = 0; i < n; i++) {
    const list = states(i).flatMap((state) =>
        [0, 1].map((bit) => ({ state, bit, e: energy(i, state, bit) })),
      ),
      min = list.reduce((a, x) => (a < x.e ? a : x.e), list[0]!.e),
      max = list.reduce((a, x) => (a > x.e ? a : x.e), list[0]!.e),
      range = max - min;
    if (range > BigInt(r.maximumLocalEnergyRange))
      return {
        status: 'three-body-chain-thermal-local-energy-range-withheld' as const,
        scope,
        certificate: null,
      };
    const entries = new Map<number, Entry[]>();
    for (const x of list) {
      const delta = Number(x.e - min),
        w = multiply(
          multiply(
            power(BigInt(r.boltzmannBase.numerator), delta),
            power(BigInt(r.boltzmannBase.denominator), Number(range) - delta),
          ),
          BigInt(r.biasPriorWeights[i]![x.bit]!),
        );
      const old = entries.get(x.state) ?? [];
      old.push({ ...x, w });
      entries.set(x.state, old);
    }
    tables.push({ shift: min, range: Number(range), entries });
  }
  type Mass = { W: bigint; M: bigint };
  const suffix: Array<Map<number, Mass>> = Array.from(
    { length: n + 1 },
    () => new Map<number, Mass>(),
  );
  for (const s of [0, 1, 2, 3]) suffix[n]!.set(s, { W: 1n, M: 0n });
  for (let i = n - 1; i >= 0; i--)
    for (const state of states(i)) {
      let W = 0n,
        M = 0n;
      for (const x of tables[i]!.entries.get(state)!) {
        const tail = suffix[i + 1]!.get(next(i, state, x.bit))!;
        W = check(W + multiply(x.w, tail.W));
        M = check(M + multiply(x.w, check(tail.M + multiply(x.e, tail.W))));
      }
      suffix[i]!.set(state, { W, M });
    }
  const root = suffix[0]!.get(-1)!;
  if (root.W === 0n)
    return {
      status: 'three-body-chain-thermal-zero-prior-mass-withheld' as const,
      scope,
      certificate: null,
    };
  const gcd = (a: bigint, b: bigint) => {
      a = a < 0n ? -a : a;
      while (b) [a, b] = [b, a % b];
      return a;
    },
    g = gcd(root.M, root.W),
    meanEnergy = { numerator: String(root.M / g), denominator: String(root.W / g) },
    samples = [];
  for (const original of r.exactRanks) {
    let rank =
      typeof original === 'number'
        ? Number.isSafeInteger(original) && original >= 0
          ? check(BigInt(original))
          : -1n
        : typeof original === 'string' &&
            original.length <= Math.ceil(r.maximumIntegerBits / 3) + 2 &&
            /^(0|[1-9][0-9]*)$/.test(original)
          ? check(BigInt(original))
          : -1n;
    if (rank < 0n || rank >= root.W)
      throw new RangeError('Original thermal rank outside exact partition weight');
    let state = -1,
      E = 0n,
      configurationWeight = 1n;
    const spins: Array<-1 | 1> = [];
    for (let i = 0; i < n; i++) {
      const chosen = tables[i]!.entries.get(state)!;
      let selected: Entry | null = null;
      for (const x of chosen) {
        const block = multiply(x.w, suffix[i + 1]!.get(next(i, state, x.bit))!.W);
        if (rank < block) {
          selected = x;
          break;
        }
        rank -= block;
      }
      if (!selected || selected.w === 0n)
        throw new Error('Exact thermal rank could not be unranked');
      rank /= selected.w;
      state = next(i, state, selected.bit);
      E += selected.e;
      configurationWeight = multiply(configurationWeight, selected.w);
      spins.push(selected.bit === 0 ? -1 : 1);
    }
    samples.push({
      rank: String(original),
      spins,
      energy: String(E),
      configurationWeight: String(configurationWeight),
      residualFromExactGround: String(E - BigInt(groundReplay.certificate.optimalEnergy)),
    });
  }
  const certificate = {
    ground,
    groundReplay,
    localEnergyScales: tables.map((x) => ({
      minimumEnergy: String(x.shift),
      energyRange: x.range,
    })),
    integerPartitionWeight: String(root.W),
    meanEnergy,
    samples,
    requiredWork: work,
    rankUniformityEstablished: false as const,
    physicalTemperatureMatchingEstablished: false as const,
    quantumAdvantageEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-exact-three-body-chain-thermal-unranking' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
