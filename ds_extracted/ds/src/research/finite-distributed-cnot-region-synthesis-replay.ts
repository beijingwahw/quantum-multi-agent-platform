import { createHash } from 'node:crypto';
import type {
  DistributedCnotGate,
  FiniteDistributedCnotRegionSynthesisRequest,
  synthesizeFiniteDistributedCnotRegion,
} from './finite-distributed-cnot-region-synthesis.js';
export type FiniteDistributedCnotRegionSynthesisReport = ReturnType<
  typeof synthesizeFiniteDistributedCnotRegion
>;
/** Independently compose binary row maps and search integer-cost layers,
 * not the producer's heap or predecessor path. */
export function verifyFiniteDistributedCnotRegionSynthesis(
  input: FiniteDistributedCnotRegionSynthesisRequest,
  claimed: FiniteDistributedCnotRegionSynthesisReport,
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
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.qubitCount, 1, 256) ||
      r.placement.length !== r.qubitCount ||
      r.placement.some((x) => typeof x !== 'string' || !x.trim()) ||
      !safe(r.gates.length, 0, 128) ||
      r.gates.some(
        (x) =>
          !safe(x.control, 0, r.qubitCount - 1) ||
          !safe(x.target, 0, r.qubitCount - 1) ||
          x.control === x.target,
      ) ||
      !safe(r.remoteGatePenalty, 0, 1000) ||
      !safe(r.maximumStates, 1, 65536) ||
      !safe(r.maximumTransitions, 1, 10000000)
    )
      return mismatch('Original distributed CNOT region invalid');
    const support = [...new Set(r.gates.flatMap((x) => [x.control, x.target]))].sort(
        (a, b) => a - b,
      ),
      n = support.length;
    if (n > 4) return mismatch('Original CNOT region support exceeds bound');
    const index = new Map(support.map((x, i) => [x, i])),
      cost = (g: DistributedCnotGate) =>
        r.placement[g.control] === r.placement[g.target] ? 1 : 1 + r.remoteGatePenalty,
      originalCost = r.gates.reduce((s, x) => s + cost(x), 0);
    if (
      c.replacement.length > originalCost ||
      c.replacement.some(
        (x) => !index.has(x.control) || !index.has(x.target) || x.control === x.target,
      )
    )
      return mismatch('Original regional replacement wire or gate population invalid');
    const identity = Array.from({ length: n }, (_, i) => 2 ** i),
      compose = (ops: readonly DistributedCnotGate[]) => {
        const v = [...identity];
        for (const g of ops)
          v[index.get(g.target)!] = v[index.get(g.target)!]! ^ v[index.get(g.control)!]!;
        return v;
      },
      encode = (v: number[]) => v.reduce((s, x, i) => s + x * 2 ** (i * n), 0),
      decode = (key: number) =>
        Array.from({ length: n }, (_, i) => Math.floor(key / 2 ** (i * n)) % 2 ** n),
      targetRows = compose(r.gates),
      target = encode(targetRows),
      identityKey = encode(identity),
      replacementRows = compose(c.replacement),
      selectedCost = c.replacement.reduce((s, x) => s + cost(x), 0);
    if (
      JSON.stringify(targetRows) !== JSON.stringify(replacementRows) ||
      selectedCost > originalCost
    )
      return mismatch('Original regional CNOT transformation or cost changed');
    const buckets = new Map<number, Set<number>>([[0, new Set([identityKey])]]),
      distance = new Map<number, number>([[identityKey, 0]]);
    let settledStates = 0,
      visitedTransitions = 0,
      optimal = -1;
    for (let d = 0; d <= originalCost && optimal < 0; d++) {
      const bucket = buckets.get(d);
      if (!bucket) continue;
      for (const key of [...bucket].sort((a, b) => a - b)) {
        if (distance.get(key) !== d) continue;
        settledStates++;
        if (key === target) {
          optimal = d;
          break;
        }
        const matrix = decode(key);
        for (let control = 0; control < n; control++)
          for (let t = 0; t < n; t++) {
            if (control === t) continue;
            if (++visitedTransitions > r.maximumTransitions)
              return mismatch('Original regional independent transition work withheld');
            const successor = [...matrix];
            successor[t] = successor[t]! ^ successor[control]!;
            const k = encode(successor),
              w = d + cost({ control: support[control]!, target: support[t]! }),
              old = distance.get(k);
            if (w > originalCost || (old !== undefined && old <= w)) continue;
            if (old === undefined && distance.size >= r.maximumStates)
              return mismatch('Original regional independent state work withheld');
            distance.set(k, w);
            const next = buckets.get(w) ?? new Set<number>();
            next.add(k);
            buckets.set(w, next);
          }
      }
    }
    if (optimal < 0 || optimal !== selectedCost)
      return mismatch('Original regional replacement is not the independent minimum weighted cost');
    const expected = {
        support,
        originalTransformRows: targetRows,
        replacement: c.replacement,
        originalCost,
        selectedCost,
        originalRemoteGates: r.gates.filter((x) => r.placement[x.control] !== r.placement[x.target])
          .length,
        replacementRemoteGates: c.replacement.filter(
          (x) => r.placement[x.control] !== r.placement[x.target],
        ).length,
        visitedTransitions,
        settledStates,
        reachedStates: distance.size,
        exactFiniteRegionalWeightedOptimumEstablished: true as const,
        globalCircuitOptimumEstablished: false as const,
        physicalCommunicationCostEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-distributed-CNOT-region-synthesis') ||
      !Object.is(
        p.scope,
        'finite-four-wire-original-CNOT-region-weighted-declared-placement-synthesis',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Independent exact CNOT region optimum or scope differs');
    return {
      status: 'verified-declared-distributed-CNOT-region-synthesis' as const,
      certificate: { ...expected, artifactDigest: digest },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
