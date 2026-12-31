import { createHash } from 'node:crypto';
import { verifyExactThreeBodyChainGround } from './exact-three-body-chain-ground-replay.js';
import type {
  ExactThreeBodyChainThermalRequest,
  evaluateExactThreeBodyChainThermal,
} from './exact-three-body-chain-thermal.js';
export type ExactThreeBodyChainThermalReport = ReturnType<
  typeof evaluateExactThreeBodyChainThermal
>;
/** Independent forward partition/first moment and reverse mass-only table.
 * Check supplied samples by their exact lexicographic weighted rank
 * intervals, rather than repeating producer division-based unranking. */
export function verifyExactThreeBodyChainThermal(
  input: ExactThreeBodyChainThermalRequest,
  claimed: ExactThreeBodyChainThermalReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      n = r.chain.fields.length,
      integer = (x: number | string) => {
        if (typeof x === 'number') {
          if (!Number.isSafeInteger(x)) throw new RangeError('Original thermal integer invalid');
          return BigInt(x);
        }
        if (typeof x !== 'string' || x.length > 65 || !/^(0|-?[1-9][0-9]*)$/.test(x))
          throw new RangeError('Original thermal integer invalid');
        return BigInt(x);
      };
    if (
      !safe(n, 1, 10000) ||
      r.biasPriorWeights.length !== n ||
      r.biasPriorWeights.some(
        (x) =>
          !Object.is(x.length, 2) || x.some((v) => !safe(v, 0, 1000000000)) || x[0] + x[1] === 0,
      ) ||
      !safe(r.boltzmannBase.numerator, 1, 1000000000) ||
      !safe(r.boltzmannBase.denominator, r.boltzmannBase.numerator, 1000000000) ||
      !safe(r.maximumLocalEnergyRange, 0, 4096) ||
      !safe(r.maximumIntegerBits, 1, 262144) ||
      !safe(r.exactRanks.length, 0, 10000) ||
      !safe(r.maximumWork, 1, 100000000) ||
      c.samples.length !== r.exactRanks.length
    )
      return mismatch('Original declared thermal-chain population or caps invalid');
    const work =
      n * (32 + 8 * Math.max(1, Math.ceil(Math.log2(r.maximumLocalEnergyRange + 1)))) +
      n * r.exactRanks.length * 6;
    if (work > r.maximumWork) return mismatch('Original declared thermal replay work exceeded');
    const groundReplay = verifyExactThreeBodyChainGround(r.chain, c.ground);
    if (
      !groundReplay.certificate ||
      JSON.stringify(groundReplay) !== JSON.stringify(c.groundReplay)
    )
      return mismatch('Original independent ground baseline differs');
    const h = r.chain.fields.map(integer),
      J = r.chain.nearestCouplings.map(integer),
      L = r.chain.nextNearestCouplings.map(integer),
      K = r.chain.tripletCouplings.map(integer),
      spin = (b: number) => (b ? 1 : -1),
      energy = (i: number, a: number, b: number, s: number) =>
        h[i]! * BigInt(s) +
        (i > 0 ? J[i - 1]! * BigInt(b * s) : 0n) +
        (i > 1 ? L[i - 2]! * BigInt(a * s) + K[i - 2]! * BigInt(a * b * s) : 0n),
      states = (i: number) => (i === 0 ? [-1] : i === 1 ? [0, 1] : [0, 1, 2, 3]),
      next = (i: number, s: number, b: number) => (i === 0 ? b : ((s & 1) << 1) | b),
      check = (x: bigint) => {
        if ((x < 0n ? -x : x).toString(2).length > r.maximumIntegerBits)
          throw new RangeError('Original thermal integer bit cap exceeded');
        return x;
      };
    type Entry = { energy: bigint; weight: bigint; bit: 0 | 1 };
    const tables: Array<Map<number, Entry[]>> = [],
      localEnergyScales = [];
    for (let i = 0; i < n; i++) {
      const list = states(i).flatMap((state) =>
          ([0, 1] as const).map((bit) => ({
            state,
            bit,
            energy: energy(i, spin((state >> 1) & 1), spin(state & 1), spin(bit)),
          })),
        ),
        sorted = list.map((x) => x.energy).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
        minimum = sorted[0]!,
        range = sorted.at(-1)! - minimum;
      if (range > BigInt(r.maximumLocalEnergyRange))
        return mismatch('Original local energy range cap exceeded');
      localEnergyScales.push({ minimumEnergy: String(minimum), energyRange: Number(range) });
      const map = new Map<number, Entry[]>();
      for (const x of list) {
        const e = x.energy - minimum,
          w = check(
            check(BigInt(r.boltzmannBase.numerator) ** e) *
              check(BigInt(r.boltzmannBase.denominator) ** (range - e)),
          ),
          weight = check(w * BigInt(r.biasPriorWeights[i]![x.bit]));
        const a = map.get(x.state) ?? [];
        a.push({ bit: x.bit, energy: x.energy, weight });
        map.set(x.state, a);
      }
      tables.push(map);
    }
    type Mass = { w: bigint; m: bigint };
    let forward = new Map<number, Mass>([[-1, { w: 1n, m: 0n }]]);
    for (let i = 0; i < n; i++) {
      const out = new Map<number, Mass>();
      for (const [state, v] of forward)
        for (const x of tables[i]!.get(state)!) {
          const k = next(i, state, x.bit),
            w = check(v.w * x.weight),
            m = check(x.weight * check(v.m + check(v.w * x.energy))),
            old = out.get(k) ?? { w: 0n, m: 0n };
          out.set(k, { w: check(old.w + w), m: check(old.m + m) });
        }
      forward = out;
    }
    const total = [...forward.values()].reduce(
      (s, x) => ({ w: check(s.w + x.w), m: check(s.m + x.m) }),
      { w: 0n, m: 0n },
    );
    if (total.w === 0n) return mismatch('Original thermal prior zero mass');
    const suffix: Array<Map<number, bigint>> = Array.from(
      { length: n + 1 },
      () => new Map<number, bigint>(),
    );
    for (const state of [0, 1, 2, 3]) suffix[n]!.set(state, 1n);
    for (let i = n - 1; i >= 0; i--)
      for (const state of states(i)) {
        const w = tables[i]!.get(state)!.reduce(
          (s, x) => check(s + check(x.weight * suffix[i + 1]!.get(next(i, state, x.bit))!)),
          0n,
        );
        suffix[i]!.set(state, w);
      }
    if (suffix[0]!.get(-1) !== total.w)
      return mismatch('Original independent forward and reverse partition disagree');
    const gcd = (a: bigint, b: bigint) => {
        a = a < 0n ? -a : a;
        while (b) [a, b] = [b, a % b];
        return a;
      },
      g = gcd(total.m, total.w),
      meanEnergy = { numerator: String(total.m / g), denominator: String(total.w / g) },
      samples = [];
    for (const [sampleIndex, original] of r.exactRanks.entries()) {
      const rank =
          typeof original === 'number'
            ? Number.isSafeInteger(original) && original >= 0
              ? check(BigInt(original))
              : -1n
            : typeof original === 'string' &&
                original.length <= Math.ceil(r.maximumIntegerBits / 3) + 2 &&
                /^(0|[1-9][0-9]*)$/.test(original)
              ? check(BigInt(original))
              : -1n,
        sample = c.samples[sampleIndex]!;
      if (
        rank < 0n ||
        rank >= total.w ||
        sample.spins.length !== n ||
        sample.spins.some((x) => !Object.is(x, -1) && !Object.is(x, 1))
      )
        return mismatch('Original thermal sample rank or spin population invalid');
      let state = -1,
        prefix = 1n,
        lower = 0n,
        e = 0n;
      for (const [i, s] of sample.spins.entries()) {
        const bit = s === -1 ? 0 : 1,
          options = tables[i]!.get(state)!,
          chosen = options[bit]!;
        if (bit === 1)
          lower = check(
            lower +
              check(check(prefix * options[0]!.weight) * suffix[i + 1]!.get(next(i, state, 0))!),
          );
        prefix = check(prefix * chosen.weight);
        e += chosen.energy;
        state = next(i, state, bit);
      }
      if (prefix === 0n || rank < lower || rank >= lower + prefix)
        return mismatch('Original thermal sample not in declared exact weighted rank interval');
      samples.push({
        rank: String(original),
        spins: sample.spins,
        energy: String(e),
        configurationWeight: String(prefix),
        residualFromExactGround: String(e - BigInt(groundReplay.certificate.optimalEnergy)),
      });
    }
    const expected = {
        ground: c.ground,
        groundReplay,
        localEnergyScales,
        integerPartitionWeight: String(total.w),
        meanEnergy,
        samples,
        requiredWork: work,
        rankUniformityEstablished: false as const,
        physicalTemperatureMatchingEstablished: false as const,
        quantumAdvantageEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-exact-three-body-chain-thermal-unranking') ||
      !Object.is(
        p.scope,
        'exact-declared-rational-base-three-body-chain-thermal-weighted-unranking',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch(
        'Original independently verified thermal partition, moment or sample differs',
      );
    return {
      status: 'verified-exact-three-body-chain-thermal-unranking' as const,
      certificate: {
        artifactDigest: digest,
        integerPartitionWeight: expected.integerPartitionWeight,
        meanEnergy,
        samples,
        rankUniformityEstablished: false as const,
        physicalTemperatureMatchingEstablished: false as const,
        quantumAdvantageEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
