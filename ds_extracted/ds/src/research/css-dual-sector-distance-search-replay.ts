import { deriveCssSectorWeightParity } from './css-sector-parity-distance-proof.js';
import { verifyCssDualSectorDistanceProof } from './css-dual-sector-distance-proof.js';
import type {
  CssDualSectorDistanceSearchRequest,
  searchCssDualSectorDistanceProof,
} from './css-dual-sector-distance-search.js';
export type CssDualSectorDistanceSearchReport = ReturnType<typeof searchCssDualSectorDistanceProof>;
/** Independently verify final explicit dual-sector bracket, exact original
 * row-space/permutation binding and each intermediate logical witness.
 * Attempt node counts remain declared effort, not CPU timing. */
export function verifyCssDualSectorDistanceSearch(
  input: CssDualSectorDistanceSearchRequest,
  claimed: CssDualSectorDistanceSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (
    !safe(n, 1, 128) ||
    !safe(r.initialWeightCutoff, 0, Math.min(n, 20)) ||
    !safe(r.maximumNodes, 0, 20000) ||
    !safe(r.maximumRounds, 1, 21) ||
    !['X', 'Z'].includes(r.provedSector)
  )
    throw new RangeError('Invalid bounded dual CSS replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    e = c.evidence;
  if (
    !Object.is(p.status, 'verified-css-dual-sector-distance-search') ||
    !Object.is(c.hardwareExecuted, false) ||
    JSON.stringify([e.qubits, e.xChecks, e.zChecks, e.xzDualityPermutation, e.provedSector]) !==
      JSON.stringify([n, r.xChecks, r.zChecks, r.xzDualityPermutation, r.provedSector]) ||
    !p.attempts.length ||
    p.attempts.length > r.maximumRounds
  )
    return mismatch('original duality or attempt population differs');
  const v = verifyCssDualSectorDistanceProof(e);
  if (JSON.stringify(v) !== JSON.stringify(c.verified))
    return mismatch('independent final dual CSS distance bracket differs');
  const H = r.provedSector === 'X' ? r.zChecks : r.xChecks,
    G = r.provedSector === 'X' ? r.xChecks : r.zChecks;
  const parse = (s: string): number[] => Array.from(s, (b) => (b === '1' ? 1 : 0));
  const rank = (rows: readonly string[]) => {
    const a = rows.map(parse);
    let row = 0;
    for (let j = 0; j < n; j++) {
      const pivot = a.findIndex((x, i) => i >= row && x[j] === 1);
      if (pivot < 0) continue;
      [a[row], a[pivot]] = [a[pivot]!, a[row]!];
      for (let i = row + 1; i < a.length; i++)
        if (a[i]![j] === 1) for (let k = j; k < n; k++) a[i]![k] = a[i]![k]! ^ a[row]![k]!;
      row++;
    }
    return row;
  };
  const rg = rank(G);
  const parity = deriveCssSectorWeightParity({
    qubits: n,
    checks: H,
    stabilizers: G,
    weightCutoff: 0,
  }).parityClass;
  let cutoff = r.initialWeightCutoff,
    total = 0,
    upper: string | undefined;
  for (const [i, a] of p.attempts.entries()) {
    if (
      a.cutoff !== cutoff ||
      !safe(a.chargedNodes, 1, r.maximumNodes) ||
      a.chargedCompletionStates !== 0
    )
      return mismatch('declared dual distance attempt budget differs');
    total += a.chargedNodes;
    if (total > r.maximumNodes) return mismatch('aggregate declared dual search budget differs');
    const final = i === p.attempts.length - 1;
    if (final) {
      if (
        a.status !== 'proved' ||
        a.witness !== null ||
        a.witnessWeight !== null ||
        e.weightCutoff !== cutoff ||
        e.upperWitness !== upper ||
        e.lowerProof.records.length !== a.chargedNodes ||
        (e.lowerProof.completionStateCap ?? 0) !== 0 ||
        (e.lowerProof.derivedCheckPairs?.length ?? 0) !== 0 ||
        e.lowerProof.records.some((node) => node.kind === 'odd-uniform-packing')
      )
        return mismatch('final dual sector proof or original rule cap differs');
    } else {
      if (
        a.status !== 'witness' ||
        a.witness === null ||
        a.witnessWeight === null ||
        !safe(a.witnessWeight, 1, cutoff) ||
        a.witness.length !== n ||
        /[^01]/.test(a.witness)
      )
        return mismatch('invalid intermediate dual sector witness');
      const w = parse(a.witness);
      if (
        w.reduce((s, x) => s + x, 0) !== a.witnessWeight ||
        H.some((h) => parse(h).reduce((s, x, j) => s ^ (x & w[j]!), 0) !== 0) ||
        rank([...G, a.witness]) === rg
      )
        return mismatch('intermediate dual sector witness is not nontrivial');
      const excludedPrevious =
        (parity === 'all-kernel-even' && (a.witnessWeight - 1) % 2 === 1) ||
        (parity === 'all-nontrivial-logicals-odd' && (a.witnessWeight - 1) % 2 === 0);
      cutoff = Math.max(0, a.witnessWeight - (excludedPrevious ? 2 : 1));
      upper = a.witness;
    }
  }
  return {
    status: 'verified-css-dual-sector-distance-search-replay' as const,
    certificate: { verified: v, hardwareExecuted: false as const },
  };
}
