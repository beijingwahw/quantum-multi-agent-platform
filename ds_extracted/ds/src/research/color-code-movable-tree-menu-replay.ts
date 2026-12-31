import { createHash } from 'node:crypto';
import {
  colorCodeEdgeCapabilities,
  type ColorCodeParityMeasurement,
} from './color-code-edge-capability.js';
import type {
  ColorCodeMovableTreeMenuRequest,
  ColorCodeMovableTreeCandidate,
  enumerateColorCodeMovableTreeMenu,
} from './color-code-movable-tree-menu.js';
export type ColorCodeMovableTreeMenuReport = ReturnType<typeof enumerateColorCodeMovableTreeMenu>;
/** Independently enumerate all simple root paths breadth-first and match
 * trees using connected edge/vertex cardinality rather than suffix pruning.
 * Require complete population and exact budget accounting. */
export function verifyColorCodeMovableTreeMenu(
  input: ColorCodeMovableTreeMenuRequest,
  claimed: ColorCodeMovableTreeMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    id = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
  if (
    r.edges.length > 2048 ||
    r.logicalPlacement.length > 256 ||
    !safe(r.maxUnionEdges, 2, 16) ||
    !safe(r.maxPathExpansions, 1, 100000) ||
    !safe(r.maxPairTrials, 1, 100000) ||
    !safe(r.maxCandidates, 1, 100000)
  )
    throw new RangeError('Invalid bounded movable tree menu replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    edgeKey = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]),
    edges = new Set<string>(),
    vertices = new Set<string>();
  for (const [a, b] of r.edges) {
    if (!id(a) || !id(b) || a === b || edges.has(edgeKey(a, b)))
      throw new RangeError('Invalid movable graph');
    edges.add(edgeKey(a, b));
    vertices.add(a);
    vertices.add(b);
  }
  if (vertices.size > 256) throw new RangeError('Movable graph vertex cap');
  const capabilities = colorCodeEdgeCapabilities(r.edges, r.edgeCapabilities);
  const placement = new Map<string, string>(),
    reserved = new Set<string>();
  for (const x of r.logicalPlacement) {
    if (
      !id(x.logicalId) ||
      !id(x.vertex) ||
      !vertices.has(x.vertex) ||
      placement.has(x.logicalId) ||
      reserved.has(x.vertex)
    )
      throw new RangeError('Invalid movable tree placement');
    placement.set(x.logicalId, x.vertex);
    reserved.add(x.vertex);
  }
  const control = placement.get(r.gate.controlId),
    target = placement.get(r.gate.targetId);
  if (!id(r.gate.id) || !control || !target || control === target)
    throw new RangeError('Invalid movable gate');
  let expansions = 0,
    pairTrials = 0;
  function enumerate(root: string, parity: ColorCodeParityMeasurement) {
    const current = [[root]],
      result = new Map<string, string[][]>();
    for (const path of current) {
      expansions++;
      if (expansions > r.maxPathExpansions) return null;
      const u = path.at(-1)!;
      if (path.length > 1) {
        const lists = result.get(u) ?? [];
        lists.push(path);
        result.set(u, lists);
      }
      if (path.length - 1 === r.maxUnionEdges) continue;
      for (const v of [...vertices].sort())
        if (!reserved.has(v) && !path.includes(v) && capabilities.supports(u, v, parity)) {
          if (current.length + expansions > 2 * r.maxPathExpansions + 1) return null;
          current.push([...path, v]);
        }
    }
    return result;
  }
  const cp = enumerate(control, 'ZZ'),
    tp = cp ? enumerate(target, 'XX') : null;
  if (!cp || !tp) return mismatch('claimed complete paths exceed replayed cap');
  const candidates: ColorCodeMovableTreeCandidate[] = [];
  for (const [aux, ps] of cp)
    for (const P of ps)
      for (const Q of tp.get(aux) ?? []) {
        if (++pairTrials > r.maxPairTrials) return mismatch('pair cap exceeded');
        const union = new Set([...P, ...Q]),
          es = new Set<string>(),
          degree = new Map<string, Set<string>>();
        for (const path of [P, Q])
          for (let i = 1; i < path.length; i++) {
            const a = path[i - 1]!,
              b = path[i]!;
            es.add(edgeKey(a, b));
            for (const [u, v] of [
              [a, b],
              [b, a],
            ] as const) {
              const s = degree.get(u) ?? new Set<string>();
              s.add(v);
              degree.set(u, s);
            }
          }
        if (
          es.size !== union.size - 1 ||
          es.size > r.maxUnionEdges ||
          [...degree.values()].some((x) => x.size > 3)
        )
          continue;
        const branch = [...degree].filter(([, v]) => v.size === 3);
        if (branch.length > 1) continue;
        const isStatic = branch.length === 0;
        for (const controlPhase of [0, 1] as const) {
          const move = controlPhase === 0 ? 'target' : 'control';
          for (const moveEndpoint of isStatic ? (['none', move] as const) : ([move] as const)) {
            if (candidates.length === r.maxCandidates) return mismatch('candidate cap exceeded');
            candidates.push({
              ...r.gate,
              controlPath: P,
              targetPath: Q,
              controlPhase,
              moveEndpoint,
            });
          }
        }
      }
  candidates.sort((a, b) => {
    const x = JSON.stringify(a),
      y = JSON.stringify(b);
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const digest = createHash('sha256')
    .update(JSON.stringify([r, candidates]))
    .digest('hex');
  if (
    JSON.stringify([
      p.pathExpansions,
      p.pairTrials,
      c.artifactDigest,
      c.candidates,
      c.candidateCount,
      c.completeWithinUnionEdgeCap,
      c.physicalLogicalChannelEstablished,
    ]) !==
    JSON.stringify([expansions, pairTrials, digest, candidates, candidates.length, true, false])
  )
    return mismatch('complete tree menu or accounting differs');
  return {
    status: 'verified-complete-movable-color-code-tree-menu' as const,
    certificate: {
      artifactDigest: digest,
      candidateCount: candidates.length,
      completeWithinUnionEdgeCap: true as const,
    },
  };
}
