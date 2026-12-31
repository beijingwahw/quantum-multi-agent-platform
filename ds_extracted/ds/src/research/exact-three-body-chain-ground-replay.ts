import { createHash } from 'node:crypto';
import type {
  ExactThreeBodyChainGroundRequest,
  solveExactThreeBodyChainGround,
} from './exact-three-body-chain-ground.js';
export type ExactThreeBodyChainGroundReport = ReturnType<typeof solveExactThreeBodyChainGround>;
/** Independently compute reverse suffix minima/counts and greedily
 * recover lexicographic ground state, rather than producer forward ranks. */
export function verifyExactThreeBodyChainGround(
  input: ExactThreeBodyChainGroundRequest,
  claimed: ExactThreeBodyChainGroundReport,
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
    const n = r.fields.length,
      integer = (x: number | string) => {
        if (typeof x === 'number') {
          if (!Number.isSafeInteger(x))
            throw new RangeError('Invalid original integer coefficient');
          return BigInt(x);
        }
        if (typeof x !== 'string' || x.length > 65 || !/^(0|-?[1-9][0-9]*)$/.test(x))
          throw new RangeError('Invalid original bounded integer coefficient');
        return BigInt(x);
      };
    if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > 10000 ||
      r.nearestCouplings.length !== Math.max(0, n - 1) ||
      r.nextNearestCouplings.length !== Math.max(0, n - 2) ||
      r.tripletCouplings.length !== Math.max(0, n - 2) ||
      !Number.isSafeInteger(r.maximumTransitions) ||
      r.maximumTransitions < 1 ||
      r.maximumTransitions > 1000000
    )
      return mismatch('Original three-body chain population invalid');
    const h = r.fields.map(integer),
      j = r.nearestCouplings.map(integer),
      l = r.nextNearestCouplings.map(integer),
      k = r.tripletCouplings.map(integer),
      energy = (i: number, a: number, b: number, s: number) =>
        h[i]! * BigInt(s) +
        (i >= 1 ? j[i - 1]! * BigInt(b * s) : 0n) +
        (i >= 2 ? l[i - 2]! * BigInt(a * s) + k[i - 2]! * BigInt(a * b * s) : 0n),
      sgn = (b: number) => (b ? 1 : -1);
    type Entry = { cost: bigint; count: bigint; choice: 0 | 1 };
    const suffix: Array<Map<number, Entry>> = Array.from(
        { length: n + 1 },
        () => new Map<number, Entry>(),
      ),
      terminal = suffix[n]!;
    for (const state of [0, 1, 2, 3]) terminal.set(state, { cost: 0n, count: 1n, choice: 0 });
    let transitions = 0;
    for (let i = n - 1; i >= 0; i--) {
      const states = i === 0 ? [-1] : i === 1 ? [0, 1] : [0, 1, 2, 3],
        next = suffix[i + 1]!;
      for (const state of states) {
        let best: Entry | null = null;
        for (const b of [0, 1] as const) {
          if (++transitions > r.maximumTransitions)
            return mismatch('Original independent chain transition cap exceeded');
          const v = next.get(i === 0 ? b : ((state & 1) << 1) | b)!,
            cost = energy(i, sgn((state >> 1) & 1), sgn(state & 1), sgn(b)) + v.cost;
          if (!best || cost < best.cost) best = { cost, count: v.count, choice: b };
          else if (cost === best.cost) best.count += v.count;
        }
        suffix[i]!.set(state, best!);
      }
    }
    const result = suffix[0]!.get(-1)!,
      lexicographicGroundSpins: Array<-1 | 1> = [];
    let state = -1;
    for (let i = 0; i < n; i++) {
      const b = suffix[i]!.get(state)!.choice;
      lexicographicGroundSpins.push(sgn(b));
      state = i === 0 ? b : ((state & 1) << 1) | b;
    }
    const expected = {
        optimalEnergy: String(result.cost),
        groundStateDegeneracy: String(result.count),
        lexicographicGroundSpins,
        transitions,
        treewidthUpperBound: Math.min(2, n - 1),
        declaredIntegerModelOnly: true as const,
        quantumAdvantageEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-exact-three-body-chain-ground-state') ||
      !Object.is(
        p.scope,
        'exact-declared-integer-open-three-body-chain-ground-state-and-degeneracy',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original independent chain optimum, degeneracy or witness differs');
    return {
      status: 'verified-exact-three-body-chain-ground-state' as const,
      certificate: { ...expected, artifactDigest: digest },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
