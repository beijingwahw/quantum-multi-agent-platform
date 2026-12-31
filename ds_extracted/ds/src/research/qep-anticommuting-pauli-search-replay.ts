import type {
  QepAnticommutingPauliSearchRequest,
  certifyQepAnticommutingPauliSearch,
} from './qep-anticommuting-pauli-search.js';
export type QepAnticommutingPauliSearchReport = ReturnType<
  typeof certifyQepAnticommutingPauliSearch
>;
export interface QepAnticommutingPauliReplayRequest {
  readonly model: QepAnticommutingPauliSearchRequest;
  readonly maximumFullPauliWords: number;
}
/** Independent complete Pauli-word census using local anticommutation
 * parity, not affine row reduction. Homogeneous population determines
 * rank; any odd zero-sum contradiction witness is checked explicitly. */
export function verifyQepAnticommutingPauliSearch(
  input: QepAnticommutingPauliReplayRequest,
  claimed: QepAnticommutingPauliSearchReport,
) {
  const r = structuredClone(input),
    m = r.model,
    p = structuredClone(claimed),
    n = m.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 32) ||
    !safe(m.variableTerms.length, 1, 128) ||
    m.axisCosts.length !== n ||
    !safe(m.maximumCandidates, 1, 1000000) ||
    !safe(r.maximumFullPauliWords, 1, 1048576) ||
    m.axisCosts.some((x) => [x.X, x.Y, x.Z].some((v) => v !== null && !safe(v, 0, 1000000)))
  )
    throw new RangeError('Invalid bounded QEP Pauli replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (n > 10 || 4 ** n > r.maximumFullPauliWords)
    return { status: 'QEP-Pauli-full-word-cap-withheld' as const, certificate: null };
  const ids = new Map<string, string>();
  for (const t of m.variableTerms) {
    if (
      !t.id ||
      t.id.length > 128 ||
      ids.has(t.id) ||
      t.pauli.length !== n ||
      !/^[IXYZ]+$/.test(t.pauli)
    )
      throw new RangeError('Invalid independent QEP term');
    ids.set(t.id, t.pauli);
  }
  const axes = ['I', 'X', 'Y', 'Z'] as const,
    anticommutes = (a: string, b: string) => a !== 'I' && b !== 'I' && a !== b;
  let homogeneous = 0,
    affine = 0,
    allowed = 0,
    best: string | null = null,
    costBest = Infinity,
    supportBest = Infinity,
    ties = 0;
  for (let mask = 0; mask < 4 ** n; mask++) {
    const word = Array.from({ length: n }, (_, i) => axes[Math.floor(mask / 4 ** i) % 4]!),
      parities = m.variableTerms.map((t) =>
        word.reduce((p, a, i) => p ^ Number(anticommutes(a, t.pauli[i]!)), 0),
      );
    if (parities.every((p) => p === 0)) homogeneous++;
    if (!parities.every((p) => p === 1)) continue;
    affine++;
    let cost = 0,
      support = 0,
      ok = true;
    for (const [i, a] of word.entries())
      if (a !== 'I') {
        support++;
        const v = m.axisCosts[i]![a];
        if (v === null) {
          ok = false;
          break;
        }
        cost += v;
      }
    if (!ok) continue;
    allowed++;
    const w = word.join('');
    if (cost < costBest || (cost === costBest && support < supportBest)) {
      best = w;
      costBest = cost;
      supportBest = support;
      ties = 1;
    } else if (cost === costBest && support === supportBest) {
      ties++;
      if (best === null || w < best) best = w;
    }
  }
  const rank = 2 * n - Math.log2(homogeneous);
  if (
    !Number.isInteger(rank) ||
    !Object.is(p.scope, 'finite-QEP-fixed-anticommuting-Pauli-coupling-search')
  )
    return mismatch('homogeneous rank or scope differs');
  if (p.status === 'certified-QEP-anticommutation-inconsistent') {
    const selected = p.certificate.contradictoryTermIds;
    if (
      affine !== 0 ||
      rank !== p.certificate.rank ||
      selected.length % 2 !== 1 ||
      new Set(selected).size !== selected.length ||
      selected.some((id) => !ids.has(id)) ||
      !Object.is(p.certificate.hardwareExecuted, false)
    )
      return mismatch('affine inconsistency witness differs');
    for (let i = 0; i < n; i++) {
      let x = 0,
        z = 0;
      for (const id of selected) {
        const a = ids.get(id)![i]!;
        x ^= Number(a === 'X' || a === 'Y');
        z ^= Number(a === 'Y' || a === 'Z');
      }
      if (x || z) return mismatch('contradictory row sum is not zero');
    }
    return {
      status: 'verified-QEP-anticommutation-inconsistent' as const,
      certificate: { rank, contradictoryTermIds: selected, hardwareExecuted: false as const },
    };
  }
  if (
    !Object.is(p.status, 'certified-QEP-anticommutation-complete-census') ||
    affine === 0 ||
    affine > m.maximumCandidates
  )
    return mismatch('affine census status or cap differs');
  const expected = [
    rank,
    2 * n - rank,
    affine,
    allowed,
    best,
    best === null ? null : costBest,
    best === null ? null : supportBest,
    ties,
    false,
  ];
  if (
    JSON.stringify([
      p.certificate.rank,
      p.certificate.nullity,
      p.certificate.completeAffineCandidates,
      p.certificate.allowedCandidates,
      p.certificate.minimumCostPauli,
      p.certificate.minimumCost,
      p.certificate.minimumSupportAtCost,
      p.certificate.optimalCostAndSupportTies,
      p.certificate.hardwareExecuted,
    ]) !== JSON.stringify(expected)
  )
    return mismatch('full Pauli census or weighted optimum differs');
  return {
    status: 'verified-QEP-anticommutation-complete-census' as const,
    certificate: {
      rank,
      minimumCostPauli: best,
      minimumCost: best === null ? null : costBest,
      minimumSupportAtCost: best === null ? null : supportBest,
      hardwareExecuted: false as const,
    },
  };
}
