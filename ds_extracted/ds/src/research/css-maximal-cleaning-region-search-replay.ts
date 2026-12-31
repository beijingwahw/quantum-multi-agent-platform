import { verifyCssCleaningSequence } from './css-cleaning-sequence-replay.js';
import type {
  CssMaximalCleaningRegionSearchRequest,
  certifyCssMaximalCleaningRegionSearch,
} from './css-maximal-cleaning-region-search.js';
export type CssMaximalCleaningRegionSearchReport = ReturnType<
  typeof certifyCssMaximalCleaningRegionSearch
>;
class WorkCap extends Error {}
/** Independent complete correctable-region census via nontrivial
 * normalizer supports and upward closure of uncorrectable masks.
 * Compare the full maximal antichain and independent bounded cleaning
 * search. No physical implementation or hierarchy lower bound follows. */
export function verifyCssMaximalCleaningRegionSearch(
  input: CssMaximalCleaningRegionSearchRequest,
  claimed: CssMaximalCleaningRegionSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    r.xChecks.length > 256 ||
    r.zChecks.length > 256 ||
    !safe(r.maximumRegionMasks, 1, 4096) ||
    !safe(r.spread, 0, n - 1) ||
    !safe(r.maxLevel, 1, 8) ||
    !safe(r.maxTransitions, 1, 10000) ||
    !safe(r.maximumExhaustiveOperations, 1, 50000000)
  )
    throw new RangeError('Invalid bounded CSS antichain replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (n > 12 || 2 ** n > r.maximumRegionMasks) return mismatch('complete region mask cap exceeded');
  const F = (1 << n) - 1,
    parse = (s: string) => {
      if (s.length !== n || !/^[01]+$/.test(s)) throw new RangeError('Invalid CSS binary row');
      return [...s].reduce((a, b, i) => a | (b === '1' ? 1 << i : 0), 0);
    },
    parity = (x: number) => {
      let a = 0;
      while (x) {
        a ^= 1;
        x &= x - 1;
      }
      return a;
    },
    indices = (x: number) =>
      Array.from({ length: n }, (_, i) => i).filter((i) => Boolean(x & (1 << i)));
  let work = 0;
  const charge = (k: number) => {
    work += k;
    if (work > r.maximumExhaustiveOperations) throw new WorkCap();
  };
  try {
    const X = r.xChecks.map(parse),
      Z = r.zChecks.map(parse);
    if (X.some((x) => Z.some((z) => parity(x & z))))
      throw new RangeError('Noncommuting CSS checks');
    const span = (rows: readonly number[]) => {
        const s = new Set([0]);
        for (const row of rows) {
          charge(s.size);
          for (const x of [...s]) s.add(x ^ row);
        }
        return s;
      },
      sx = span(X),
      sz = span(Z),
      bad = Array<boolean>(F + 1).fill(false);
    if (n - Math.log2(sx.size) - Math.log2(sz.size) < 1)
      throw new RangeError('CSS code must encode logical qubits');
    for (let mask = 0; mask <= F; mask++) {
      charge(X.length + Z.length + 1);
      if (
        (!sx.has(mask) && Z.every((z) => parity(mask & z) === 0)) ||
        (!sz.has(mask) && X.every((x) => parity(mask & x) === 0))
      )
        bad[mask] = true;
    }
    // Mark every superset of a supported nontrivial logical operator.
    for (let i = 0; i < n; i++)
      for (let mask = 0; mask <= F; mask++)
        if (mask & (1 << i)) {
          charge(1);
          if (bad[mask ^ (1 << i)]) bad[mask] = true;
        }
    const maximal = bad.flatMap((uncorrectable, mask) =>
      !uncorrectable && indices(F ^ mask).every((i) => bad[mask | (1 << i)])
        ? [{ id: String(mask).padStart(4, '0'), qubits: indices(mask) }]
        : [],
    );
    if (maximal.length > 24 || JSON.stringify(maximal) !== JSON.stringify(c.maximalRegions))
      return mismatch('complete maximal-region antichain differs');
    const model = {
        qubits: n,
        xChecks: r.xChecks,
        zChecks: r.zChecks,
        edges: r.edges,
        cleanableRegions: maximal,
        spread: r.spread,
        maxLevel: r.maxLevel,
        maxTransitions: r.maxTransitions,
      },
      replay = verifyCssCleaningSequence(
        { model, maximumExhaustiveOperations: r.maximumExhaustiveOperations },
        c.cleaningProof,
      );
    if (!replay.certificate) return mismatch('complete-family cleaning frontier replay withheld');
    const count = bad.filter((x) => !x).length,
      level = replay.certificate.level,
      completed = replay.certificate.declaredSearchStatus !== 'budget-exhausted';
    if (
      !Object.is(p.status, 'certified-CSS-maximal-cleaning-region-search') ||
      !Object.is(p.scope, 'complete-finite-CSS-maximal-cleaning-region-search') ||
      JSON.stringify([
        c.completeRegionMaskCount,
        c.correctableRegionCount,
        c.independentCleaningReplay,
        c.minimumSufficientLevelWithinCompleteRegionFamily,
        c.searchCompleted,
        c.hardwareExecuted,
      ]) !== JSON.stringify([F + 1, count, replay, level, completed, false])
    )
      return mismatch('complete region counts or shortest-sequence evidence differs');
    return {
      status: 'verified-CSS-maximal-cleaning-region-search' as const,
      certificate: {
        completeRegionMaskCount: F + 1,
        correctableRegionCount: count,
        maximalRegions: maximal,
        minimumSufficientLevelWithinCompleteRegionFamily: level,
        searchCompleted: completed,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof WorkCap)
      return { status: 'CSS-maximal-region-replay-work-cap-withheld' as const, certificate: null };
    throw e;
  }
}
