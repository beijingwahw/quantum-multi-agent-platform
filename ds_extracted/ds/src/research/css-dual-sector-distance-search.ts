import { produceCssLowerBoundProof } from './css-proof-producer.js';
import {
  verifyCssDualSectorDistanceProof,
  type CssDualSectorDistanceProofRequest,
} from './css-dual-sector-distance-proof.js';
import { deriveCssSectorWeightParity } from './css-sector-parity-distance-proof.js';
import type { CssDistanceProofSearchAttempt } from './css-distance-proof-search.js';
export interface CssDualSectorDistanceSearchRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly xzDualityPermutation: readonly number[];
  readonly provedSector: 'X' | 'Z';
  readonly initialWeightCutoff: number;
  readonly maximumNodes: number;
  readonly maximumRounds: number;
}
/** One-sector bounded witness-guided search, followed by independent parity
 * and X/Z dual verification. Every report carries the actual final proof. */
export function searchCssDualSectorDistanceProof(input: CssDualSectorDistanceSearchRequest) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.qubits, 1, 128) ||
    !safe(r.initialWeightCutoff, 0, Math.min(r.qubits, 20)) ||
    !safe(r.maximumNodes, 0, 20000) ||
    !safe(r.maximumRounds, 1, 21) ||
    !['X', 'Z'].includes(r.provedSector)
  )
    throw new RangeError('Invalid bounded dual CSS distance search');
  const xSector = r.provedSector === 'X';
  const base = {
    qubits: r.qubits,
    checks: xSector ? r.zChecks : r.xChecks,
    stabilizers: xSector ? r.xChecks : r.zChecks,
  };
  const parity = deriveCssSectorWeightParity({ ...base, weightCutoff: 0 }).parityClass;
  let cutoff = r.initialWeightCutoff,
    remaining = r.maximumNodes,
    upperWitness: string | undefined;
  const attempts: CssDistanceProofSearchAttempt[] = [];
  for (let round = 0; round < r.maximumRounds && remaining > 0; round++) {
    const proof = produceCssLowerBoundProof({ ...base, weightCutoff: cutoff }, remaining, {
      halfPacking: true,
      minimumSupportClosure: true,
    });
    const charged =
      proof.status === 'proved'
        ? proof.proof.records.length
        : proof.status === 'witness'
          ? Math.min(remaining, proof.nodes + 1)
          : proof.nodes;
    remaining -= charged;
    attempts.push({
      cutoff,
      status: proof.status,
      chargedNodes: charged,
      chargedCompletionStates: 0,
      witnessWeight: proof.status === 'witness' ? proof.weight : null,
      witness: proof.status === 'witness' ? proof.witness : null,
    });
    if (proof.status === 'proved') {
      const evidence: CssDualSectorDistanceProofRequest = {
        qubits: r.qubits,
        xChecks: r.xChecks,
        zChecks: r.zChecks,
        xzDualityPermutation: r.xzDualityPermutation,
        provedSector: r.provedSector,
        weightCutoff: cutoff,
        lowerProof: proof.proof,
        ...(upperWitness === undefined ? {} : { upperWitness }),
      };
      const verified = verifyCssDualSectorDistanceProof(evidence);
      return {
        status: 'verified-css-dual-sector-distance-search' as const,
        attempts,
        certificate: { evidence, verified, hardwareExecuted: false as const },
      };
    }
    if (proof.status === 'budget-exhausted') break;
    if (!safe(proof.weight, 1, cutoff))
      throw new Error('Dual CSS search witness does not tighten cutoff');
    upperWitness = proof.witness;
    const excludedPrevious =
      (parity === 'all-kernel-even' && (proof.weight - 1) % 2 === 1) ||
      (parity === 'all-nontrivial-logicals-odd' && (proof.weight - 1) % 2 === 0);
    cutoff = Math.max(0, proof.weight - (excludedPrevious ? 2 : 1));
  }
  return {
    status: 'css-dual-sector-distance-search-withheld' as const,
    attempts,
    certificate: null,
  };
}
