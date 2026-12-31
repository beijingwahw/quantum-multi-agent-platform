import { createHash } from 'node:crypto';
export interface CssFiniteDecoderBipartiteLocalityRequest {
  readonly qubits: number;
  readonly checkRows: readonly string[];
  readonly decoder: ReadonlyArray<{ readonly syndrome: string; readonly correction: string }>;
  readonly maxRadius: number;
  readonly maxWork: number;
}
/** Finite sufficient support-locality diagnostic: every correction site
 * must be within the declared bipartite Tanner-graph distance of an active
 * measured check. This is not the paper's full circuit fault-cluster proof. */
export function certifyCssFiniteDecoderBipartiteLocality(
  input: CssFiniteDecoderBipartiteLocalityRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-complete-decoder-support-Tanner-distance-locality-not-circuit-fault-cluster' as const;
  const n = r.qubits,
    m = r.checkRows.length,
    safe = (v: number, a: number, b: number) => Number.isSafeInteger(v) && v >= a && v <= b,
    valid = (s: string, len: number) =>
      typeof s === 'string' && s.length === len && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 128) ||
    !safe(m, 1, 16) ||
    !safe(r.maxRadius, 0, n + m) ||
    !safe(r.maxWork, 1, 2_000_000) ||
    r.checkRows.some((s) => !valid(s, n) || !s.includes('1')) ||
    r.decoder.length > 2 ** m
  )
    throw new RangeError('Invalid bounded finite decoder locality request');
  const decoder = new Map<string, string>();
  for (const row of r.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(row.syndrome))
      throw new RangeError('Invalid duplicate finite locality decoder row');
    decoder.set(row.syndrome, row.correction);
  }
  if (decoder.size !== 2 ** m)
    return { status: 'decoder-table-incomplete' as const, scope, certificate: null };
  const graph = Array.from({ length: n + m }, () => [] as number[]);
  for (const [j, row] of r.checkRows.entries())
    for (let i = 0; i < n; i++)
      if (row[i] === '1') {
        graph[i]!.push(n + j);
        graph[n + j]!.push(i);
      }
  let work = 0,
    worst = 0,
    unreachable = false,
    violations = 0;
  type Witness = { syndrome: string; correction: string; qubit: number; distance: number | null };
  let first: Witness | null = null,
    furthest: Witness | null = null;
  for (const [syndrome, correction] of decoder) {
    const distances = Array<number>(n + m).fill(-1),
      queue: number[] = [];
    for (let j = 0; j < m; j++)
      if (syndrome[j] === '1') {
        distances[n + j] = 0;
        queue.push(n + j);
      }
    // The queue grows as vertices are first discovered.
    for (const u of queue) {
      if (work === r.maxWork)
        return { status: 'locality-work-budget-exhausted' as const, scope, certificate: null };
      work++;
      for (const v of graph[u]!) {
        if (work === r.maxWork)
          return { status: 'locality-work-budget-exhausted' as const, scope, certificate: null };
        work++;
        if (distances[v] === -1) {
          distances[v] = distances[u]! + 1;
          queue.push(v);
        }
      }
    }
    let bad = false;
    for (let i = 0; i < n; i++)
      if (correction[i] === '1') {
        if (work === r.maxWork)
          return { status: 'locality-work-budget-exhausted' as const, scope, certificate: null };
        work++;
        const d = distances[i]!,
          w = { syndrome, correction, qubit: i, distance: d < 0 ? null : d };
        if (d < 0) {
          unreachable = true;
          bad = true;
          first ??= w;
          if (furthest?.distance !== null) furthest = w;
        } else {
          if (d > worst) {
            worst = d;
            if (!unreachable) furthest = w;
          }
          if (d > r.maxRadius) {
            bad = true;
            first ??= w;
          }
        }
      }
    if (bad) violations++;
  }
  return {
    status:
      violations === 0 ? ('certified-finite-locality' as const) : ('locality-violated' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([n, r.checkRows, r.decoder, r.maxRadius]))
        .digest('hex'),
      decoderRows: decoder.size,
      requiredRadius: unreachable ? null : worst,
      violatingRows: violations,
      firstViolation: first,
      furthestCorrection: furthest,
      work,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
