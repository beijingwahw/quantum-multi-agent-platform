import { gf2Rank, parseBinaryRow } from './binary-linear.js';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
export interface GraphStateBroadcastWitnessRequest {
  readonly adjacency: readonly string[];
  readonly charlieVertex: number;
  readonly vertexCover: readonly number[];
  readonly cutSide: readonly number[];
  readonly copies: number;
  readonly ghzDimension: string;
  readonly outgoingRecords: string;
  readonly maxIntegerBits: number;
}
export interface GraphStateBroadcastSearchRequest {
  readonly adjacency: readonly string[];
  readonly maxMasks: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const bit = (i: number) => 1n << BigInt(i);
function graph(adjacency: readonly string[], limit: number) {
  const n = adjacency.length;
  if (!int(n, 2, limit)) throw new RangeError('Invalid bounded graph-state size');
  const rows = Array.from(adjacency, (s) => parseBinaryRow(s, n, 'graph-state adjacency'));
  for (let i = 0; i < n; i++) {
    if (rows[i]! & bit(i)) throw new RangeError('Graph state self loop');
    for (let j = 0; j < i; j++)
      if (Boolean(rows[i]! & bit(j)) !== Boolean(rows[j]! & bit(i)))
        throw new RangeError('Asymmetric graph state');
  }
  return { n, rows, all: bit(n) - 1n };
}
function subset(xs: readonly number[], n: number) {
  if (
    xs.length > n ||
    new Set(xs).size !== xs.length ||
    Array.from(xs).some((i) => !int(i, 0, n - 1))
  )
    throw new RangeError('Invalid graph witness subset');
  return xs.reduce((mask, i) => mask | bit(i), 0n);
}
function isCover(rows: readonly bigint[], all: bigint, cover: bigint) {
  const other = all ^ cover;
  return rows.every((v, i) => !(other & bit(i)) || !(v & other));
}
function rankCut(rows: readonly bigint[], all: bigint, left: bigint) {
  return gf2Rank(rows.filter((_, i) => Boolean(left & bit(i))).map((v) => v & (all ^ left)));
}
function positiveInteger(s: string, bits: number) {
  if (typeof s !== 'string' || s.length > Math.ceil(bits / 3) + 1 || !/^[1-9][0-9]*$/.test(s))
    throw new RangeError('Invalid bounded GHZ/message supply');
  const n = BigInt(s);
  if (n.toString(2).length > bits) throw new RangeError('GHZ/message integer budget exceeded');
  return n;
}
/** Theorem 3, arXiv:2612.46843v1: a vertex cover of size r and a cut
 * of GF(2) rank r jointly establish exact fixed-source squared fidelity.
 * A mismatched witness never licenses the theorem's equality. One vertex
 * is held by Charlie; receiver messages are free in the declared model.
 */
export function certifyGraphStateBroadcastFidelity(r: GraphStateBroadcastWitnessRequest) {
  const g = graph(r.adjacency, 128),
    bits = r.maxIntegerBits;
  if (!int(r.charlieVertex, 0, g.n - 1) || !int(r.copies, 1, 4096) || !int(bits, 1, 65536))
    throw new RangeError('Invalid graph broadcast model');
  const cover = subset(r.vertexCover, g.n),
    cut = subset(r.cutSide, g.n);
  if (!isCover(g.rows, g.all, cover))
    throw new RangeError('Declaring subset is not a vertex cover');
  const rank = rankCut(g.rows, g.all, cut),
    rsize = r.vertexCover.length,
    s = g.rows[r.charlieVertex] === 0n ? 0 : 1;
  const K = positiveInteger(r.ghzDimension, bits),
    M = positiveInteger(r.outgoingRecords, bits);
  if (rank !== rsize)
    return {
      status: 'witness-ranks-differ' as const,
      coverSize: rsize,
      cutRank: rank,
      charlieEntropyBits: s,
      optimalSquaredFidelity: null,
      perfectRequirements: null,
    };
  const ghzExponent = rsize * r.copies,
    recordExponent = (rsize - s) * r.copies;
  if (recordExponent < 0 || ghzExponent >= bits || recordExponent >= bits)
    throw new RangeError('Graph-state supply exponent exceeds bit budget');
  const D = 1n << BigInt(ghzExponent),
    B = 1n << BigInt(recordExponent);
  let n = 1n,
    d = 1n;
  if (K * d < n * D) {
    n = K;
    d = D;
  }
  if (M * d < n * B) {
    n = M;
    d = B;
  }
  return {
    status: 'exact-certified' as const,
    coverSize: rsize,
    cutRank: rank,
    charlieEntropyBits: s,
    optimalSquaredFidelity: serializeExactProbability(exactProbability(n, d, bits)),
    perfectRequirements: {
      ghzDimension: D.toString(),
      outgoingRecords: B.toString(),
      qubitGhzStates: ghzExponent,
      outgoingBits: recordExponent,
    },
    asymptoticBroadcastBitsPerCopy: rsize - s,
    scope: 'fixed-common-ghz-source-ideal-graph-state-free-receiver-messages' as const,
  };
}
/** Bounded search for the theorem's equality witnesses, without claiming
 * every graph has equal maximum cut rank and minimum vertex cover. */
export function searchGraphStateBroadcastWitness(r: GraphStateBroadcastSearchRequest) {
  const g = graph(r.adjacency, 18);
  if (!int(r.maxMasks, 1, 1 << g.n)) throw new RangeError('Invalid graph witness search budget');
  const toIndices = (mask: bigint) =>
    Array.from({ length: g.n }, (_, i) => i).filter((i) => Boolean(mask & bit(i)));
  let cover = g.all,
    cut = 0n,
    size = g.n,
    rank = 0,
    examined = 0;
  for (let raw = 0; raw < 1 << g.n && examined < r.maxMasks; raw++) {
    const m = BigInt(raw),
      indices = toIndices(m);
    examined++;
    if (indices.length < size && isCover(g.rows, g.all, m)) {
      cover = m;
      size = indices.length;
    }
    // Complementary cuts have the same GF(2) rank.
    if ((raw & 1) === 0) {
      const actual = rankCut(g.rows, g.all, m);
      if (actual > rank) {
        rank = actual;
        cut = m;
      }
    }
    if (size === rank)
      return {
        status: 'equal-witness-found' as const,
        examined,
        vertexCover: toIndices(cover),
        cutSide: toIndices(cut),
        coverSize: size,
        cutRank: rank,
      };
  }
  return {
    status: examined === 1 << g.n ? ('no-equal-witness' as const) : ('budget-exhausted' as const),
    examined,
    vertexCover: toIndices(cover),
    cutSide: toIndices(cut),
    coverSize: size,
    cutRank: rank,
  };
}
