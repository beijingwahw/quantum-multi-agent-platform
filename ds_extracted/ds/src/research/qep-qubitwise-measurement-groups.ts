import {
  verifyQepAnticommutingPauliSearch,
  type QepAnticommutingPauliReplayRequest,
  type QepAnticommutingPauliSearchReport,
} from './qep-anticommuting-pauli-search-replay.js';
export interface QepQubitwiseMeasurementGroupsRequest {
  readonly couplingRequest: QepAnticommutingPauliReplayRequest;
  readonly couplingProof: QepAnticommutingPauliSearchReport;
  readonly trainableTermIds: readonly string[];
  readonly maximumSearchNodes: number;
}
class NodeCap extends Error {}
/** Finite exact coloring of the qubitwise-incompatible measurement graph.
 * Terms share a product-basis measurement only if their nonidentity
 * local axes agree at every site. This is stricter than arbitrary
 * global commutation and does not assume a Clifford readout circuit. */
export function certifyQepQubitwiseMeasurementGroups(input: QepQubitwiseMeasurementGroupsRequest) {
  const r = structuredClone(input),
    scope = 'finite-QEP-minimum-qubitwise-product-basis-groups' as const,
    v = verifyQepAnticommutingPauliSearch(r.couplingRequest, r.couplingProof);
  if (
    !Number.isSafeInteger(r.maximumSearchNodes) ||
    r.maximumSearchNodes < 1 ||
    r.maximumSearchNodes > 10000000 ||
    r.trainableTermIds.length < 1 ||
    r.trainableTermIds.length > 20 ||
    new Set(r.trainableTermIds).size !== r.trainableTermIds.length
  )
    throw new RangeError('Invalid bounded QEP group search');
  if (
    v.status !== 'verified-QEP-anticommutation-complete-census' ||
    !v.certificate.minimumCostPauli
  )
    return { status: 'QEP-measurement-coupling-proof-withheld' as const, scope, certificate: null };
  const m = r.couplingRequest.model,
    map = new Map(m.variableTerms.map((t) => [t.id, t.pauli])),
    terms = r.trainableTermIds
      .map((id) => {
        const word = map.get(id);
        if (word === undefined) throw new RangeError('Unknown trainable QEP term');
        return { id, word };
      })
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    N = terms.length,
    incompatible = (a: string, b: string) =>
      [...a].some((x, i) => x !== 'I' && b[i] !== 'I' && x !== b[i]),
    adj = terms.map((a, i) => terms.map((b, j) => i !== j && incompatible(a.word, b.word)));
  let nodes = 0;
  try {
    for (let k = 1; k <= N; k++) {
      const colors = Array<number>(N).fill(-1);
      function search(used: number, assigned: number): boolean {
        if (++nodes > r.maximumSearchNodes) throw new NodeCap();
        if (assigned === N) return true;
        let pick = -1,
          bestSaturation = -1,
          bestDegree = -1;
        for (let i = 0; i < N; i++)
          if (colors[i] === -1) {
            const neighbors = adj[i]!,
              saturation = new Set(colors.filter((c, j) => c >= 0 && neighbors[j])).size,
              degree = neighbors.filter(Boolean).length;
            if (
              saturation > bestSaturation ||
              (saturation === bestSaturation && degree > bestDegree)
            ) {
              pick = i;
              bestSaturation = saturation;
              bestDegree = degree;
            }
          }
        const forbidden = new Set(colors.filter((c, j) => c >= 0 && adj[pick]![j]));
        for (let color = 0; color < Math.min(k, used + 1); color++)
          if (!forbidden.has(color)) {
            colors[pick] = color;
            if (search(Math.max(used, color + 1), assigned + 1)) return true;
            colors[pick] = -1;
          }
        return false;
      }
      if (!search(0, 0)) continue;
      const groups = Array.from({ length: k }, (_, color) => {
        const members = terms.filter((_, i) => colors[i] === color),
          basis = Array<string>(m.qubits).fill('I');
        for (const t of members)
          for (const [i, a] of [...t.word].entries())
            if (a !== 'I') {
              if (basis[i] !== 'I' && basis[i] !== a)
                throw new Error('Product measurement grouping invariant');
              basis[i] = a;
            }
        return { termIds: members.map((x) => x.id), productBasis: basis.join('') };
      });
      return {
        status: 'certified-QEP-minimum-qubitwise-measurement-groups' as const,
        scope,
        certificate: {
          minimumProductBasisGroups: k,
          groups,
          searchNodes: nodes,
          independentCouplingReplay: v,
          globalCommutingMeasurementOptimalityEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    }
    throw new Error('Finite QEP coloring invariant');
  } catch (e) {
    if (e instanceof NodeCap)
      return {
        status: 'QEP-measurement-group-search-cap-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
