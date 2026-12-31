import { verifyQepAnticommutingPauliSearch } from './qep-anticommuting-pauli-search-replay.js';
import type {
  QepQubitwiseMeasurementGroupsRequest,
  certifyQepQubitwiseMeasurementGroups,
} from './qep-qubitwise-measurement-groups.js';
export type QepQubitwiseMeasurementGroupsReport = ReturnType<
  typeof certifyQepQubitwiseMeasurementGroups
>;
class ReplayCap extends Error {}
/** Independently check complete disjoint term coverage, product bases,
 * and impossibility of a smaller group count by direct ordered set
 * partitions with local axis union. No DSATUR producer call. */
export function verifyQepQubitwiseMeasurementGroups(
  input: QepQubitwiseMeasurementGroupsRequest,
  claimed: QepQubitwiseMeasurementGroupsReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumSearchNodes) ||
    r.maximumSearchNodes < 1 ||
    r.maximumSearchNodes > 10000000 ||
    r.trainableTermIds.length < 1 ||
    r.trainableTermIds.length > 20 ||
    new Set(r.trainableTermIds).size !== r.trainableTermIds.length
  )
    throw new RangeError('Invalid bounded QEP grouping replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyQepAnticommutingPauliSearch(r.couplingRequest, r.couplingProof);
  if (
    v.status !== 'verified-QEP-anticommutation-complete-census' ||
    !v.certificate.minimumCostPauli
  )
    return mismatch('fixed QEP coupling proof withheld');
  const m = r.couplingRequest.model,
    map = new Map(m.variableTerms.map((t) => [t.id, t.pauli])),
    terms = r.trainableTermIds
      .map((id) => {
        const w = map.get(id);
        if (w === undefined) throw new RangeError('Unknown trainable QEP term');
        return { id, word: w };
      })
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    seen = new Set<string>(),
    empty = 'I'.repeat(m.qubits);
  const merge = (a: string, b: string) => {
    let out = '';
    for (let i = 0; i < a.length; i++) {
      const x = a[i]!,
        y = b[i]!;
      if (x !== 'I' && y !== 'I' && x !== y) return null;
      out += x === 'I' ? y : x;
    }
    return out;
  };
  if (
    !Number.isSafeInteger(c.minimumProductBasisGroups) ||
    c.minimumProductBasisGroups < 1 ||
    c.minimumProductBasisGroups !== c.groups.length ||
    !Number.isSafeInteger(c.searchNodes) ||
    c.searchNodes < 1 ||
    c.searchNodes > r.maximumSearchNodes
  )
    return mismatch('group count or declared work cap differs');
  for (const g of c.groups) {
    if (!g.termIds.length) return mismatch('empty measurement group');
    let basis = empty;
    for (const id of g.termIds) {
      if (!r.trainableTermIds.includes(id) || seen.has(id))
        return mismatch('missing, duplicate or unknown trainable term');
      seen.add(id);
      const merged = merge(basis, map.get(id)!);
      if (merged === null) return mismatch('incompatible product basis');
      basis = merged;
    }
    if (basis !== g.productBasis) return mismatch('product basis differs');
  }
  if (seen.size !== terms.length) return mismatch('incomplete trainable measurement population');
  let nodes = 0;
  function exists(i: number, bases: string[], k: number): boolean {
    if (++nodes > r.maximumSearchNodes) throw new ReplayCap();
    if (i === terms.length) return true;
    const word = terms[i]!.word;
    for (let j = 0; j < bases.length; j++) {
      const merged = merge(bases[j]!, word);
      if (merged === null) continue;
      const next = [...bases];
      next[j] = merged;
      if (exists(i + 1, next, k)) return true;
    }
    return bases.length < k && exists(i + 1, [...bases, word], k);
  }
  try {
    if (c.minimumProductBasisGroups > 1 && exists(0, [], c.minimumProductBasisGroups - 1))
      return mismatch('a smaller product-basis partition exists');
    if (
      !Object.is(p.status, 'certified-QEP-minimum-qubitwise-measurement-groups') ||
      !Object.is(p.scope, 'finite-QEP-minimum-qubitwise-product-basis-groups') ||
      JSON.stringify([
        c.independentCouplingReplay,
        c.globalCommutingMeasurementOptimalityEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([v, false, false])
    )
      return mismatch('coupling evidence or measurement scope differs');
    return {
      status: 'verified-QEP-minimum-qubitwise-measurement-groups' as const,
      certificate: {
        minimumProductBasisGroups: c.minimumProductBasisGroups,
        groups: c.groups,
        independentSearchNodes: nodes,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof ReplayCap)
      return { status: 'QEP-measurement-group-replay-cap-withheld' as const, certificate: null };
    throw e;
  }
}
