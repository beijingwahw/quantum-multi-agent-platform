import type {
  CssAutoBlockLossResourceArtifactRequest,
  compileCssAutoBlockLossResourceArtifact,
} from './css-auto-block-loss-resource-artifact.js';
import { verifyCssBlockLossResourceArtifact } from './css-block-loss-resource-artifact-replay.js';
export type CssAutoBlockLossResourceArtifactReport = ReturnType<
  typeof compileCssAutoBlockLossResourceArtifact
>;
/** Independently obtain canonical RREF support components using explicit
 * boolean arrays, then replay the original declared geometry proof. */
export function verifyCssAutoBlockLossResourceArtifact(
  input: CssAutoBlockLossResourceArtifactRequest,
  claimed: CssAutoBlockLossResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    g = r.geometry,
    n = g.qubits;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    artifact: null,
  });
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    g.xChecks.length > 128 ||
    g.zChecks.length > 128 ||
    !Number.isSafeInteger(r.maximumDecompositionWork) ||
    r.maximumDecompositionWork < 1 ||
    r.maximumDecompositionWork > 100000000
  )
    throw new RangeError('Invalid bounded automatic CSS component replay');
  if (!p.artifact) return { status: 'producer-withheld' as const, artifact: null };
  const initialWork =
      n *
      (1 + g.xChecks.length * (g.xChecks.length + 1) + g.zChecks.length * (g.zChecks.length + 1)),
    remaining = r.maximumDecompositionWork - initialWork;
  if (remaining <= 0) return mismatch('automatic component work allowance exceeded');
  const reduced = (items: readonly string[]) => {
    const rows = items.map((x) => {
      if (typeof x !== 'string' || x.length !== n || /[^01]/.test(x))
        throw new RangeError('Invalid CSS component check');
      return Array.from(x, (b) => b === '1');
    });
    let pivot = 0;
    for (let c = n - 1; c >= 0; c--) {
      const at = rows.findIndex((x, i) => i >= pivot && x[c]);
      if (at < 0) continue;
      [rows[at], rows[pivot]] = [rows[pivot]!, rows[at]!];
      for (let i = 0; i < rows.length; i++)
        if (i !== pivot && rows[i]![c])
          for (let j = 0; j < n; j++) rows[i]![j] = rows[i]![j] !== rows[pivot]![j];
      pivot++;
    }
    return rows.slice(0, pivot);
  };
  const adj = Array.from({ length: n }, () => new Set<number>());
  for (const row of [...reduced(g.xChecks), ...reduced(g.zChecks)]) {
    const support = row.flatMap((b, i) => (b ? [i] : []));
    for (const q of support.slice(1)) {
      adj[support[0]!]!.add(q);
      adj[q]!.add(support[0]!);
    }
  }
  const seen = new Set<number>(),
    blocks: Array<{ id: string; qubits: number[] }> = [];
  for (let q = 0; q < n; q++)
    if (!seen.has(q)) {
      const pending = [q],
        sites: number[] = [];
      seen.add(q);
      while (pending.length) {
        const i = pending.pop()!;
        sites.push(i);
        for (const j of adj[i]!)
          if (!seen.has(j)) {
            seen.add(j);
            pending.push(j);
          }
      }
      blocks.push({ id: 'component-' + blocks.length, qubits: sites.sort((a, b) => a - b) });
    }
  if (Object.is(p.proof, null)) return mismatch('automatic block proof absent');
  const v = verifyCssBlockLossResourceArtifact(
    { geometry: g, blocks, maximumDecompositionWork: remaining },
    p.proof,
  );
  const a = p.artifact;
  if (
    !v.artifact ||
    !Object.is(p.status, 'verified-css-auto-block-loss-resource-artifact') ||
    !Object.is(a.hardwareExecuted, false) ||
    !Object.is(
      a.scope,
      'verified-canonical-css-components-and-loss-region-proof-not-device-performance',
    ) ||
    a.initialDecompositionWork !== initialWork ||
    JSON.stringify(a.blocks) !== JSON.stringify(blocks) ||
    a.encodedQubits !== v.artifact.encodedQubits ||
    a.regionsCharged !== v.artifact.regionsCharged
  )
    return mismatch('independent canonical component or loss proof differs');
  return {
    status: 'verified-css-auto-block-loss-resource-artifact-replay' as const,
    artifact: {
      blockCount: blocks.length,
      encodedQubits: a.encodedQubits,
      regionsCharged: a.regionsCharged,
      hardwareExecuted: false as const,
    },
  };
}
