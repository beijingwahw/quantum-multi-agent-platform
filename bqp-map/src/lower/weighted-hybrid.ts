/**
 * Finite numerical check of the general phase-query hybrid argument.
 * Query index x occupies a contiguous block of W complex amplitudes.
 * Oracle-independent operations are two-coordinate rotations and phases.
 * For reference pre-query mass w[t,x], distance d[x] <= 2 sum sqrt(w[t,x]).
 * Minkowski over x gives ||d||_2 <= 2q. The output projectors partition
 * the register, hence sqrt(sum p[x]) <= 1 + 2q. Only the uniform average,
 * not each individual marked input, obeys the universal success cap.
 */
export type QueryGate =
  | { readonly kind: "rotate"; readonly a: number; readonly b: number; readonly angle: number }
  | { readonly kind: "phase"; readonly a: number; readonly angle: number };

export interface WeightedHybridInput {
  readonly N: number;
  readonly workspace: number;
  readonly initialBasis: number;
  /** Layer 0 precedes query 1; final layer follows the last query. */
  readonly layers: ReadonlyArray<readonly QueryGate[]>;
  readonly maxWork: number;
}

export interface WeightedHybridResult {
  readonly queries: number;
  readonly marks: ReadonlyArray<{ readonly distance: number; readonly weightedBound: number; readonly success: number; readonly referenceOutputMass: number }>;
  readonly squaredDistance: number;
  readonly squaredDistanceBound: number;
  readonly averageSuccess: number;
  readonly averageSuccessCap: number;
  readonly maxSuccess: number;
  readonly numericalChecksHold: boolean;
  readonly work: number;
}

export function weightedHybridCheck(i: WeightedHybridInput): WeightedHybridResult {
  const { N, workspace, initialBasis, layers, maxWork } = i;
  if (!Number.isSafeInteger(N) || N < 1 || N > 64 || !Number.isSafeInteger(workspace) || workspace < 1 || workspace > 16 ||
      !Number.isSafeInteger(maxWork) || maxWork < 1 || layers.length < 1 || layers.length > 65) throw new RangeError("invalid hybrid dimensions");
  const dim = N * workspace, q = layers.length - 1;
  if (!Number.isSafeInteger(initialBasis) || initialBasis < 0 || initialBasis >= dim) throw new RangeError("invalid initial basis");
  let gates = 0;
  for (const layer of layers) {
    if (layer.length > maxWork - gates) throw new RangeError("hybrid work exhausted");
    gates += layer.length;
    for (const g of layer) {
      if (!(["phase", "rotate"] as readonly string[]).includes(g.kind) || !Number.isSafeInteger(g.a) || g.a < 0 || g.a >= dim || !Number.isFinite(g.angle) ||
          (g.kind !== "phase" && (!Number.isSafeInteger(g.b) || g.b < 0 || g.b >= dim || g.b === g.a))) throw new RangeError("invalid hybrid gate");
    }
  }
  const work = (N + 1) * (dim * (q + 2) + gates);
  if (!Number.isSafeInteger(work) || work > maxWork) throw new RangeError("hybrid work exhausted");
  const weighted = new Float64Array(N);
  let normError = 0;
  function evolve(mark: number): Float64Array {
    const s = new Float64Array(2 * dim);
    s[2 * initialBasis] = 1;
    for (let t = 0; t < layers.length; t++) {
      for (const g of layers[t]!) {
        const a = 2 * g.a, c = Math.cos(g.angle), sn = Math.sin(g.angle);
        if (g.kind === "phase") {
          const r = s[a]!, v = s[a+1]!;
          s[a] = c*r - sn*v;
          s[a+1] = sn*r + c*v;
        } else {
          const b = 2*g.b;
          for (let z = 0; z < 2; z++) {
            const x = s[a+z]!, y = s[b+z]!;
            s[a+z] = c*x - sn*y;
            s[b+z] = sn*x + c*y;
          }
        }
      }
      if (t === q) break;
      if (mark < 0) {
        for (let x = 0; x < N; x++) weighted[x] = weighted[x]! + 2*Math.sqrt(mass(s,x));
      } else {
        for (let k = 2*mark*workspace; k < 2*(mark+1)*workspace; k++) s[k] = -s[k]!;
      }
    }
    normError = Math.max(normError, Math.abs(s.reduce((acc, v) => acc + v*v, 0)-1));
    return s;
  }
  function mass(s: Float64Array, x: number): number {
    let z=0;
    for (let k=2*x*workspace; k<2*(x+1)*workspace; k++) z += s[k]!**2;
    return z;
  }
  const reference = evolve(-1);
  const marks = Array.from({length:N}, (_, x) => {
    const state = evolve(x);
    const distance = Math.sqrt(state.reduce((a,v,k)=>a+(v-reference[k]!)**2,0));
    return { distance, weightedBound: weighted[x]!, success: mass(state,x), referenceOutputMass: mass(reference,x) };
  });
  const squaredDistance = marks.reduce((a,m)=>a+m.distance**2,0);
  const squaredDistanceBound = 4*q*q;
  const averageSuccess = marks.reduce((a,m)=>a+m.success,0)/N;
  const averageSuccessCap = Math.min(1, (2*q+1)**2/N);
  const tolerance = 1e-10;
  return { queries:q, marks, squaredDistance, squaredDistanceBound, averageSuccess, averageSuccessCap,
    maxSuccess: Math.max(...marks.map(m=>m.success)), work,
    numericalChecksHold: normError <= tolerance && marks.every(m=>m.distance <= m.weightedBound + tolerance &&
      Math.sqrt(m.success) <= Math.sqrt(m.referenceOutputMass)+m.distance+tolerance) &&
      Math.sqrt(squaredDistance) <= 2*q+tolerance && averageSuccess <= averageSuccessCap+tolerance };
}
