import { deriveCssSectorWeightParity } from './css-sector-parity-distance-proof.js';
import { verifyCssParityDistanceBracket } from './css-parity-distance-bracket.js';
import {
  verifyCssDistanceProofBracket,
  type CssDistanceProofSectorEvidence,
} from './css-distance-proof-bracket.js';
import type {
  searchCssDistanceProofBracket,
  CssDistanceProofSearchRequest,
  CssDistanceProofSearchAttempt,
} from './css-distance-proof-search.js';
export type CssDistanceProofSearchReport = ReturnType<typeof searchCssDistanceProofBracket>;
/** Independently verify the final explicit two-sector bracket and the declared
 * sequence of strict witness-guided cutoffs. Attempted node charges are an
 * internally consistent declared ledger, not an independent CPU trace. */
export function verifyCssDistanceProofSearch(
  input: CssDistanceProofSearchRequest,
  claimed: CssDistanceProofSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (
    !safe(r.qubits, 1, 128) ||
    !safe(r.initialWeightCutoff, 0, Math.min(r.qubits, 20)) ||
    !safe(r.maximumRoundsPerSector, 1, 21) ||
    !safe(r.maximumNodesPerSector, 0, 20000) ||
    !safe(r.maximumDerivedCheckPairs ?? 0, 0, 128) ||
    !safe(r.maximumUniformPackingDenominator ?? 0, 0, 8) ||
    !safe(r.maximumCompletionBits ?? 0, 0, 12) ||
    !safe(r.maximumCompletionStatesPerSector ?? 0, 0, 100000) ||
    (r.enableParityRefinement !== undefined && typeof r.enableParityRefinement !== 'boolean')
  )
    throw new RangeError('Invalid bounded CSS adaptive replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate;
  if (
    !Object.is(p.status, 'css-adaptive-distance-proof-verified') ||
    !Object.is(c.hardwareExecuted, false) ||
    JSON.stringify(p.x.evidence) !== JSON.stringify(c.evidence.x) ||
    JSON.stringify(p.z.evidence) !== JSON.stringify(c.evidence.z)
  )
    return mismatch('final sector evidence differs');
  const verified =
    r.enableParityRefinement === true
      ? verifyCssParityDistanceBracket(r, c.evidence)
      : verifyCssDistanceProofBracket(r, c.evidence);
  if (JSON.stringify(verified) !== JSON.stringify(c.verified))
    return mismatch('independent final CSS distance bracket differs');
  const n = r.qubits;
  const parse = (s: string): number[] => Array.from(s, (b) => (b === '1' ? 1 : 0));
  const rank = (s: readonly string[]) => {
    const rows = s.map(parse);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const pivot = rows.findIndex((x, j) => j >= k && x[i] === 1);
      if (pivot < 0) continue;
      [rows[k], rows[pivot]] = [rows[pivot]!, rows[k]!];
      for (let j = k + 1; j < rows.length; j++)
        if (rows[j]![i] === 1)
          for (let l = i; l < n; l++) rows[j]![l] = rows[j]![l]! ^ rows[k]![l]!;
      k++;
    }
    return k;
  };
  const verifySector = (
    attempts: readonly CssDistanceProofSearchAttempt[],
    e: CssDistanceProofSectorEvidence,
    checks: readonly string[],
    stabilizers: readonly string[],
  ) => {
    if (!attempts.length || attempts.length > r.maximumRoundsPerSector) return false;
    const parity =
      r.enableParityRefinement === true
        ? deriveCssSectorWeightParity({ qubits: n, checks, stabilizers, weightCutoff: 0 })
            .parityClass
        : 'unrestricted';
    let cutoff = r.initialWeightCutoff,
      total = 0,
      completionTotal = 0,
      lastWitness: string | undefined;
    for (const [index, a] of attempts.entries()) {
      if (
        a.cutoff !== cutoff ||
        !safe(a.chargedNodes, 1, r.maximumNodesPerSector) ||
        !safe(a.chargedCompletionStates, 0, r.maximumCompletionStatesPerSector ?? 0)
      )
        return false;
      total += a.chargedNodes;
      const completionRemaining = (r.maximumCompletionStatesPerSector ?? 0) - completionTotal;
      completionTotal += a.chargedCompletionStates;
      if (
        total > r.maximumNodesPerSector ||
        completionTotal > (r.maximumCompletionStatesPerSector ?? 0)
      )
        return false;
      const last = index === attempts.length - 1;
      if (last)
        return (
          a.status === 'proved' &&
          a.witness === null &&
          a.witnessWeight === null &&
          a.chargedNodes === e.lowerProof.records.length &&
          e.weightCutoff === cutoff &&
          e.upperWitness === lastWitness &&
          (e.lowerProof.completionStateCap ?? 0) <= completionRemaining &&
          e.lowerProof.records
            .filter((node) => node.kind === 'enumerated-completions')
            .every((node) => node.freeCount <= (r.maximumCompletionBits ?? 0)) &&
          e.lowerProof.records.reduce(
            (sum, node) => sum + (node.kind === 'enumerated-completions' ? node.statesVisited : 0),
            0,
          ) === a.chargedCompletionStates &&
          (e.lowerProof.derivedCheckPairs?.length ?? 0) <= (r.maximumDerivedCheckPairs ?? 0) &&
          e.lowerProof.records.every(
            (node) =>
              node.kind !== 'odd-uniform-packing' ||
              node.denominator <= (r.maximumUniformPackingDenominator ?? 0),
          )
        );
      if (
        a.status !== 'witness' ||
        a.witness === null ||
        a.witnessWeight === null ||
        !safe(a.witnessWeight, 1, cutoff) ||
        a.witness.length !== n ||
        /[^01]/.test(a.witness)
      )
        return false;
      const w = parse(a.witness);
      if (
        w.reduce<number>((sum, x) => sum + x, 0) !== a.witnessWeight ||
        checks.some(
          (h) => parse(h).reduce<number>((parity, x, i) => parity ^ (x & w[i]!), 0) !== 0,
        ) ||
        rank([...stabilizers, a.witness]) === rank(stabilizers)
      )
        return false;
      lastWitness = a.witness;
      const excludedPrevious =
        (parity === 'all-kernel-even' && (a.witnessWeight - 1) % 2 === 1) ||
        (parity === 'all-nontrivial-logicals-odd' && (a.witnessWeight - 1) % 2 === 0);
      cutoff = Math.max(0, a.witnessWeight - (excludedPrevious ? 2 : 1));
    }
    return false;
  };
  if (
    !verifySector(p.x.attempts, c.evidence.x, r.zChecks, r.xChecks) ||
    !verifySector(p.z.attempts, c.evidence.z, r.xChecks, r.zChecks)
  )
    return mismatch('declared witness progression or proof resource caps differ');
  return {
    status: 'verified-css-adaptive-distance-proof-search' as const,
    certificate: {
      verified,
      hardwareExecuted: false as const,
      scope: 'verified-final-distance-and-declared-witness-progression-not-cpu-trace' as const,
    },
  };
}
