/**
 * The classical search wall, verified by exhaustive enumeration of the FULL
 * model — not by citing a lemma.
 *
 * Model: a deterministic q-query algorithm for unique-item search is a binary
 * decision tree of depth q; every internal node queries some index i and
 * branches on the oracle's yes/no answer. We grant success the moment the
 * marked index is queried (the algorithm may legally keep querying after a
 * "yes" — the enumeration keeps those dumb subtrees, so nothing is assumed
 * away). Uniform success = Pr over the uniform marked item.
 *
 * Machine-checked statements (see exp3):
 *   1. max over ALL trees of uniform hit success = min(q,N)/N exactly,
 *   2. every enumerated tree (and every randomly sampled one) satisfies
 *      uniform success <= q/N — Yao's ingredient: since every deterministic
 *      tree is capped, so is every distribution over trees (randomized),
 *      hence every randomized algorithm has some input where it succeeds
 *      with probability <= q/N,
 *   3. worst-case success reaches 1 only when q >= N (sequential scan).
 *
 * This is not general output success, which allows a final unqueried guess.
 * The tree count is N^(2^q - 1): full trees at (N,q) = (8,3) already sweep
 * 2,097,152 distinct algorithms.
 */

export interface TreeSweep {
  N: number;
  q: number;
  trees: number;
  maxUniform: number;
  allWithinCap: boolean; // every tree <= q/N
  worstCaseSuccess: number; // max over trees of min over inputs
}

interface TreeEval {
  uniform: number;
  worstCase: number;
}

/** Success profile of one tree (flat heap layout, node v queries query[v], children 2v+1 / 2v+2). */
function evaluateTree(query: readonly number[], N: number, q: number): TreeEval {
  let hits = 0;
  let worst = 1;
  for (let x = 0; x < N; x++) {
    let v = 0;
    let found = false;
    for (let d = 0; d < q; d++) {
      const qi = query[v] as number;
      if (qi === x) {
        found = true;
        break;
      }
      v = 2 * v + 2; // "no" branch
    }
    if (found) hits++;
    else worst = 0;
  }
  return { uniform: hits / N, worstCase: worst };
}

export function exhaustiveDecisionTrees(N: number, q: number): TreeSweep {
  const nodes = 2 ** q - 1; // internal nodes
  const query = new Array<number>(nodes).fill(0);
  let trees = 0;
  let maxUniform = 0;
  let allWithinCap = true;
  let worstCaseSuccess = 0;

  const rec = (v: number): void => {
    if (v === nodes) {
      trees++;
      const ev = evaluateTree(query, N, q);
      if (ev.uniform > maxUniform + 1e-15) maxUniform = ev.uniform;
      if (ev.uniform > q / N + 1e-12) allWithinCap = false;
      if (ev.worstCase > worstCaseSuccess) worstCaseSuccess = ev.worstCase;
      return;
    }
    for (let i = 0; i < N; i++) {
      query[v] = i;
      rec(v + 1);
    }
  };
  rec(0);

  return { N, q, trees, maxUniform, allWithinCap, worstCaseSuccess };
}

/** Random deep trees for the randomized-algebra spot check at sizes full enumeration cannot reach. */
export function randomTreeSpotCheck(N: number, q: number, trials: number, seed: number): { maxUniform: number; cap: number } {
  // xorshift-style inline seeding to avoid importing RNG into the lower-bound core
  let s = seed >>> 0 || 1;
  const rnd = (): number => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  const nodes = 2 ** q - 1;
  const query = new Array<number>(nodes).fill(0);
  let maxUniform = 0;
  for (let t = 0; t < trials; t++) {
    for (let v = 0; v < nodes; v++) query[v] = Math.floor(rnd() * N);
    const ev = evaluateTree(query, N, q);
    if (ev.uniform > maxUniform) maxUniform = ev.uniform;
  }
  return { maxUniform, cap: q / N };
}

/** The sequential scan: a tree achieving worst-case verified-hit success 1. */
export function sequentialScanSuccess(N: number): { queries: number; worstCase: number } {
  return { queries: N, worstCase: 1 };
}

/** Output model, not verified-hit: one unqueried candidate may be guessed. */
export function classicalOutputSearchCap(N: number, q: number): number {
  if (!Number.isSafeInteger(N) || N < 1 || !Number.isSafeInteger(q) || q < 0) throw new RangeError("invalid search budget");
  return q >= N - 1 ? 1 : (q + 1) / N;
}

/**
 * Exhaust the all-negative query path and final guess. On any positive
 * answer the mark is known, so all other branches are dominated by returning
 * that answer. Every optimal deterministic output algorithm has a path of
 * this form. Randomization is a convex mixture of such deterministic paths.
 */
export function exhaustiveOutputPaths(N: number, q: number, maxPaths = 1_000_000): TreeSweep {
  const cap = classicalOutputSearchCap(N, q);
  if (!Number.isSafeInteger(maxPaths) || maxPaths < 1 || q > 64) throw new RangeError("invalid enumeration budget");
  let count = 1;
  for (let i = 0; i <= q; i++) {
    if (count > Math.floor(maxPaths / N)) throw new RangeError("output path budget exceeded");
    count *= N;
  }
  const path = new Array<number>(q + 1).fill(0);
  let trees = 0, maxUniform = 0, worstCaseSuccess = 0, allWithinCap = true;
  const visit = (i: number): void => {
    if (i === path.length) {
      const hits = new Set(path).size;
      trees++;
      maxUniform = Math.max(maxUniform, hits / N);
      worstCaseSuccess = Math.max(worstCaseSuccess, Number(hits === N));
      allWithinCap &&= hits / N <= cap;
      return;
    }
    for (let x = 0; x < N; x++) { path[i] = x; visit(i + 1); }
  };
  visit(0);
  return { N, q, trees, maxUniform, allWithinCap, worstCaseSuccess };
}
