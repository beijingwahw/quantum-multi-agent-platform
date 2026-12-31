/**
 * Exact Grover machinery over a search space of size N (basis states 0..N-1).
 *
 * Two independent computations of the same quantity:
 *   1. closed form  success(k) = sin^2((2k+1)*theta),  theta = arcsin(sqrt(t/N))
 *   2. exact state-vector evolution (oracle O flips the sign of marked
 *      amplitudes, then diffusion D = 2|s><s| - I), success = sum of marked
 *      amplitudes squared.
 * They must agree to machine precision — this is the three-way referee
 * (closed form / simulation / classical exhaustive) behind every "quantum
 * upper bound" certificate in the atlas.
 */

/** Uniform t-subset, q distinct classical queries and one final guess if all negative.
 * The miss probability is the ratio C(N-t,q+1)/C(N,q+1).
 * Numerically stable for small probabilities via log1p/expm1.
 */
export function classicalMarkedOutputCap(N: number, t: number, q: number): number {
  if (!Number.isSafeInteger(N) || N < 1 || !Number.isSafeInteger(t) || t < 1 || t > N ||
      !Number.isSafeInteger(q) || q < 0) throw new RangeError("invalid marked search dimensions");
  if (q >= N-t) return 1;
  if (t === 1) return (q+1)/N;
  const draws=q+1;
  // Use symmetry of the hypergeometric miss ratio to iterate the smaller side.
  const terms=Math.min(t,draws), excluded=Math.max(t,draws);
  if (terms > 1_000_000) throw new RangeError("classical marked reference work exceeded");
  let logMiss=0;
  for(let i=0;i<terms;i++) logMiss += Math.log1p(-excluded/(N-i));
  return -Math.expm1(logMiss);
}

/** Grover angle theta = arcsin(sqrt(t/N)) for t marked items in a space of size N. */
export function groverTheta(N: number, t: number): number {
  return Math.asin(Math.sqrt(t / N));
}

/** Closed-form success probability sin^2((2k+1)*theta) after k Grover iterations. */
export function groverSuccessClosedForm(N: number, t: number, k: number): number {
  return Math.sin((2 * k + 1) * groverTheta(N, t)) ** 2;
}

/** Exact success probability: k Grover iterations evolved on the state vector, marked probability mass summed. */
export function groverSuccessExact(N: number, marked: readonly number[], k: number): number {
  if (!Number.isSafeInteger(N) || N < 1 || !Number.isSafeInteger(k) || k < 0 || new Set(marked).size !== marked.length) throw new RangeError("invalid or duplicate Grover query input");
  for (const x of marked) {
    if (!Number.isInteger(x) || x < 0 || x >= N) {
      throw new Error(`groverSuccessExact: marked address ${x} outside [0, ${N})`);
    }
  }
  const psi = new Float64Array(N).fill(1 / Math.sqrt(N));
  for (let iter = 0; iter < k; iter++) {
    for (const x of marked) psi[x] = -psi[x]!;
    let mean = 0;
    for (let i = 0; i < N; i++) mean += psi[i] as number;
    mean /= N;
    for (let i = 0; i < N; i++) psi[i] = 2 * mean - (psi[i] as number);
  }
  let s = 0;
  for (const x of marked) s += (psi[x] as number) ** 2;
  return s;
}

/** k maximizing the closed-form success (searched over the natural range). */
export function optimalK(N: number, t: number): number {
  // t = 0 makes theta = 0, so the search bound ceil(pi / (4*theta)) is Infinity
  // and the sweep below never terminates — reject the degenerate density up
  // front instead of hanging (the t > N side is NaN through the same bound).
  if (!Number.isSafeInteger(N) || N < 1 || !Number.isSafeInteger(t) || t < 1 || t > N) {
    throw new Error(`optimalK: need 1 <= t <= N (got t=${t}, N=${N})`);
  }
  const theta = groverTheta(N, t);
  const hi = Math.ceil(Math.PI / (4 * theta)) + 3;
  if (hi > 1_000_000) throw new RangeError("Grover iteration reference work exceeded");
  let best = 0;
  let bestP = -1;
  for (let k = 0; k <= hi; k++) {
    const p = groverSuccessClosedForm(N, t, k);
    if (p > bestP) {
      bestP = p;
      best = k;
    }
  }
  return best;
}

export interface GroverRun {
  N: number;
  t: number;
  k: number;
  successClosedForm: number;
  successExact: number;
  /** Classical uniform-output success with the same query budget (includes final guess). */
  classicalSameQueries: number;
}

/** One full certificate run at the optimal iteration count: N, t, k*, both success computations, the matched classical output wall. */
export function groverRun(N: number, marked: readonly number[]): GroverRun {
  const t = marked.length;
  if (t === 0) {
    throw new Error(`groverRun: need at least one marked item (empty marked set makes the k* sweep diverge)`);
  }
  const k = optimalK(N, t);
  return {
    N,
    t,
    k,
    successClosedForm: groverSuccessClosedForm(N, t, k),
    successExact: groverSuccessExact(N, marked, k),
    classicalSameQueries: classicalMarkedOutputCap(N, t, k),
  };
}
