import type {
  CssCleaningSequenceRequest,
  certifyCssCleaningSequence,
} from './css-cleaning-sequence.js';
export type CssCleaningSequenceReport = ReturnType<typeof certifyCssCleaningSequence>;
export interface CssCleaningSequenceReplayRequest {
  readonly model: CssCleaningSequenceRequest;
  readonly maximumExhaustiveOperations: number;
}
class ExhaustiveCap extends Error {}
/** Independently enumerate CSS normalizer and stabilizer spans in a
 * bounded binary space, then reconstruct every deduplicated breadth
 * frontier using shortest-path distances. Verify the declared search's
 * first witness and no shorter candidate sequence, not global optimality. */
export function verifyCssCleaningSequence(
  input: CssCleaningSequenceReplayRequest,
  claimed: CssCleaningSequenceReport,
) {
  const r = structuredClone(input),
    m = r.model,
    p = structuredClone(claimed),
    n = m.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.maximumExhaustiveOperations, 1, 50000000) ||
    !safe(n, 1, 128) ||
    m.xChecks.length > 256 ||
    m.zChecks.length > 256 ||
    !safe(m.cleanableRegions.length, 1, 24) ||
    !safe(m.spread, 0, n - 1) ||
    !safe(m.maxLevel, 1, 8) ||
    !safe(m.maxTransitions, 1, 10000)
  )
    throw new RangeError('Invalid bounded independent CSS sequence request');
  if (n > 16)
    return { status: 'CSS-cleaning-exhaustive-qubit-cap-withheld' as const, certificate: null };
  const F = (1 << n) - 1,
    mask = (indices: readonly number[]) => indices.reduce((a, i) => a | (1 << i), 0),
    indices = (x: number) =>
      Array.from({ length: n }, (_, i) => i).filter((i) => Boolean(x & (1 << i))),
    parse = (s: string) => {
      if (s.length !== n || !/^[01]+$/.test(s)) throw new RangeError('Invalid CSS row');
      return mask([...s].flatMap((b, i) => (b === '1' ? [i] : [])));
    },
    parity = (x: number) => {
      let v = 0;
      while (x) {
        x &= x - 1;
        v ^= 1;
      }
      return v;
    };
  let work = 0;
  function charge(k: number) {
    work += k;
    if (work > r.maximumExhaustiveOperations) throw new ExhaustiveCap();
  }
  try {
    const X = m.xChecks.map(parse),
      Z = m.zChecks.map(parse);
    if (X.some((x) => Z.some((z) => parity(x & z))))
      throw new RangeError('Noncommuting CSS checks');
    const span = (rows: readonly number[]) => {
        const s = new Set([0]);
        for (const row of rows) {
          charge(s.size);
          for (const x of [...s]) s.add(x ^ row);
        }
        return [...s];
      },
      sx = span(X),
      sz = span(Z),
      k = n - Math.log2(sx.length) - Math.log2(sz.length);
    if (k < 1 || !Number.isInteger(k)) throw new RangeError('CSS model must encode logical qubits');
    const cx: number[] = [],
      cz: number[] = [];
    for (let x = 0; x <= F; x++) {
      charge(X.length + Z.length + 1);
      if (Z.every((z) => parity(z & x) === 0)) cx.push(x);
      if (X.every((y) => parity(y & x) === 0)) cz.push(x);
    }
    const rankCache = new Map<
      number,
      { size: number; logicalX: number; logicalZ: number; correctable: boolean }
    >();
    const rank = (region: number) => {
      const cached = rankCache.get(region);
      if (cached) return cached;
      const count = (rows: readonly number[]) => {
          charge(rows.length);
          return rows.filter((x) => (x & ~region) === 0).length;
        },
        logicalX = Math.log2(count(cx)) - Math.log2(count(sx)),
        logicalZ = Math.log2(count(cz)) - Math.log2(count(sz)),
        value = {
          size: indices(region).length,
          logicalX,
          logicalZ,
          correctable: logicalX === 0 && logicalZ === 0,
        };
      if (
        !Number.isInteger(logicalX) ||
        !Number.isInteger(logicalZ) ||
        logicalX < 0 ||
        logicalZ < 0
      )
        throw new Error('CSS exhaustive quotient invariant');
      rankCache.set(region, value);
      return value;
    };
    const distances = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? 0 : Infinity)),
    );
    for (const [a, b] of m.edges) {
      if (!safe(a, 0, n - 1) || !safe(b, 0, n - 1) || a === b || distances[a]![b] === 1)
        throw new RangeError('Invalid CSS graph edge');
      distances[a]![b] = 1;
      distances[b]![a] = 1;
    }
    for (let t = 0; t < n; t++)
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          distances[i]![j] = Math.min(distances[i]![j]!, distances[i]![t]! + distances[t]![j]!);
    charge(n ** 3);
    if (distances.some((row) => row.some((d) => !Number.isFinite(d))))
      throw new RangeError('CSS graph must be connected');
    const ids = new Set<string>(),
      regions = m.cleanableRegions
        .map((x) => {
          if (
            !x.id ||
            ids.has(x.id) ||
            new Set(x.qubits).size !== x.qubits.length ||
            x.qubits.some((y) => !safe(y, 0, n - 1))
          )
            throw new RangeError('Invalid CSS cleaning region');
          ids.add(x.id);
          const bits = mask(x.qubits);
          return { id: x.id, bits, rank: rank(bits) };
        })
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      regionRanks = regions.map((x) => ({ id: x.id, ...x.rank }));
    const usable = regions.filter((x) => x.rank.correctable),
      neighborhood = (bits: number, radius: number) =>
        mask(indices(F).filter((i) => indices(bits).some((j) => distances[i]![j]! <= radius)));
    let frontier = new Map<number, CssCleaningSequenceReport['steps']>([[F, []]]),
      transitions = 0,
      completed = 0;
    function compare(
      status: CssCleaningSequenceReport['status'],
      level: number | null,
      steps: CssCleaningSequenceReport['steps'],
    ) {
      if (
        JSON.stringify([
          p.status,
          p.level,
          p.steps,
          p.logicalQubits,
          p.regionRanks,
          p.transitions,
          p.completedLevels,
        ]) !== JSON.stringify([status, level, steps, k, regionRanks, transitions, completed])
      )
        return mismatch('independent CSS frontier or correctability evidence differs');
      return {
        status: 'verified-CSS-cleaning-sequence' as const,
        certificate: {
          declaredSearchStatus: status,
          level,
          steps,
          logicalQubits: k,
          transitions,
          completedLevels: completed,
          exhaustiveOperations: work,
          hardwareExecuted: false as const,
        },
      };
    }
    for (let level = 1; level <= m.maxLevel; level++) {
      const radius = m.spread * 2 ** (level - 1),
        next = new Map<number, CssCleaningSequenceReport['steps']>();
      const candidates = usable.map((x) => ({
        id: x.id,
        neighborhood: neighborhood(F ^ x.bits, radius),
      }));
      charge(usable.length * n * n);
      for (const [previous, steps] of frontier)
        for (const candidate of candidates) {
          if (transitions >= m.maxTransitions) return compare('budget-exhausted', null, []);
          transitions++;
          charge(1);
          const intersection = previous & candidate.neighborhood;
          if (next.has(intersection)) continue;
          const intersectionRank = rank(intersection),
            updated = [
              ...steps,
              {
                cleanAwayFrom: candidate.id,
                radius,
                neighborhood: indices(candidate.neighborhood),
                intersection: indices(intersection),
                intersectionRank,
              },
            ];
          if (intersectionRank.correctable) return compare('certified', level, updated);
          next.set(intersection, updated);
        }
      completed = level;
      frontier = next;
      if (frontier.size === 0) break;
    }
    return compare('no-sequence-in-candidates', null, []);
  } catch (e) {
    if (e instanceof ExhaustiveCap)
      return { status: 'CSS-cleaning-exhaustive-work-cap-withheld' as const, certificate: null };
    throw e;
  }
}
