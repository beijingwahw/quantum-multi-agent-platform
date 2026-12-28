import {
  optimizeSpectralLinearFilter,
  type SpectralEnergyWeight,
} from './spectral-linear-filter.js';
export interface SpectralRootAdaptationRequest {
  readonly spectrum: readonly SpectralEnergyWeight[];
  readonly degree: number;
  readonly coordinateSweeps: number;
  readonly maxMomentEvaluations: number;
  readonly maxFactorEvaluations: number;
}
export interface SpectralRootUpdate {
  readonly phase: 'greedy' | 'coordinate';
  readonly index: number;
  readonly root: number;
  readonly normalizedMeanBefore: number;
  readonly normalizedMeanAfter: number;
}
export interface SpectralRootAdaptationReport {
  readonly status:
    'completed' | 'stationary-support' | 'budget-exhausted' | 'numerically-unresolved';
  readonly energyOrigin: number;
  readonly energyWidth: number;
  readonly greedyRoots: readonly number[];
  readonly roots: readonly number[];
  readonly greedyMean: number;
  readonly finalMean: number;
  readonly finalProbabilities: readonly number[];
  readonly momentEvaluations: number;
  readonly factorEvaluations: number;
  readonly updates: readonly SpectralRootUpdate[];
}
const TOL = 512 * Number.EPSILON;
/** A bounded ideal GOLS / coordinate-root adaptation baseline. Always build
 * each leave-one-root-out distribution from original weights; dividing current
 * weights by the removed root loses exactly annihilated energy components.
 * Log-domain products avoid unnecessary underflow, and unresolved nonzero
 * weights are not silently treated as zero. Each coordinate update is accepted
 * only after independent conditional reweighting decreases the mean. */
export function planAdaptiveSpectralFilter(
  request: SpectralRootAdaptationRequest,
): SpectralRootAdaptationReport {
  const { spectrum, degree, coordinateSweeps, maxMomentEvaluations, maxFactorEvaluations } =
    request;
  if (
    !Number.isSafeInteger(degree) ||
    degree < 1 ||
    degree > 16 ||
    !Number.isSafeInteger(coordinateSweeps) ||
    coordinateSweeps < 0 ||
    coordinateSweeps > 16 ||
    !Number.isSafeInteger(maxMomentEvaluations) ||
    maxMomentEvaluations < 1 ||
    maxMomentEvaluations > 256 ||
    !Number.isSafeInteger(maxFactorEvaluations) ||
    maxFactorEvaluations < 1 ||
    maxFactorEvaluations > 5_000_000
  )
    throw new RangeError('Invalid spectral filter work limits');
  // Validate once and reuse original support. Initial result is not a promoted filter.
  const initial = optimizeSpectralLinearFilter(spectrum);
  const energyOrigin = initial.minimumOccupiedEnergy,
    energyWidth = initial.occupiedEnergyWidth;
  let total = 0,
    correction = 0;
  for (const s of spectrum) {
    const y = s.probability - correction,
      t = total + y;
    correction = t - total - y;
    total = t;
  }
  const p0 = spectrum.map((s) => s.probability / total);
  const x = spectrum.map((s) =>
    s.probability === 0 || energyWidth === 0 ? 0 : (s.energy - energyOrigin) / energyWidth,
  );
  const mean = (p: readonly number[]) => p.reduce((sum, w, i) => sum + w * x[i]!, 0);
  const asEnergy = (m: number) => energyOrigin + energyWidth * Math.min(1, Math.max(0, m));
  let factorEvaluations = 0,
    momentEvaluations = 1;
  let status: SpectralRootAdaptationReport['status'] = 'completed';
  const currentStatus = (): SpectralRootAdaptationReport['status'] => status;
  const updates: SpectralRootUpdate[] = [];
  let roots: number[] = [],
    current = p0,
    currentMean = mean(p0);
  function reweight(factors: readonly number[]): number[] | null {
    if (factors.length === 0) return [...p0];
    const cost = factors.length * spectrum.length;
    if (factorEvaluations + cost > maxFactorEvaluations) {
      status = 'budget-exhausted';
      return null;
    }
    factorEvaluations += cost;
    const logs = p0.map((p, i) => {
      if (p === 0) return -Infinity;
      let value = Math.log(p);
      for (const root of factors) {
        const gap = Math.abs(x[i]! - root);
        if (gap === 0) return -Infinity;
        value += 2 * Math.log(gap);
      }
      return value;
    });
    let max = -Infinity;
    for (const v of logs) max = Math.max(max, v);
    if (!Number.isFinite(max)) {
      status = 'numerically-unresolved';
      return null;
    }
    const weights = logs.map((v) => (v === -Infinity ? 0 : Math.exp(v - max)));
    if (weights.some((v, i) => v === 0 && logs[i] !== -Infinity)) {
      status = 'numerically-unresolved';
      return null;
    }
    const z = weights.reduce((s, v) => s + v, 0);
    const result = weights.map((v) => v / z);
    if (result.some((v, i) => v === 0 && weights[i] !== 0)) {
      status = 'numerically-unresolved';
      return null;
    }
    return result;
  }
  function nextRoot(p: readonly number[]): number | null {
    if (momentEvaluations >= maxMomentEvaluations) {
      status = 'budget-exhausted';
      return null;
    }
    momentEvaluations++;
    const r = optimizeSpectralLinearFilter(x.map((energy, i) => ({ energy, probability: p[i]! })));
    if (r.status !== 'optimized') {
      status = r.status;
      return null;
    }
    return r.minimumOccupiedEnergy + r.occupiedEnergyWidth * r.normalizedRoot!;
  }
  function tryCandidate(
    candidate: readonly number[],
    phase: SpectralRootUpdate['phase'],
    index: number,
  ): boolean {
    const p = reweight(candidate);
    if (p === null) return false;
    const m = mean(p);
    if (!Number.isFinite(m) || m > currentMean + TOL) {
      status = 'numerically-unresolved';
      return false;
    }
    if (currentMean - m <= TOL) return false;
    updates.push({
      phase,
      index,
      root: candidate[index]!,
      normalizedMeanBefore: currentMean,
      normalizedMeanAfter: m,
    });
    current = p;
    currentMean = m;
    roots = [...candidate];
    return true;
  }
  for (let i = 0; i < degree; i++) {
    if (i === 0 && initial.status !== 'optimized') {
      status = initial.status;
      break;
    }
    const root = i === 0 ? initial.normalizedRoot : nextRoot(current);
    if (root === null) break;
    if (!tryCandidate([...roots, root], 'greedy', i)) {
      if (currentStatus() === 'completed') status = 'numerically-unresolved';
      break;
    }
  }
  const greedyRoots = [...roots],
    greedyMean = asEnergy(currentMean);
  const blocked = () => status === 'budget-exhausted' || status === 'numerically-unresolved';
  if (!blocked() && roots.length > 0) {
    for (let sweep = 0; sweep < coordinateSweeps; sweep++) {
      let improved = false;
      for (let i = 0; i < roots.length; i++) {
        const leaveOut = reweight(roots.filter((_, j) => i !== j));
        if (leaveOut === null) break;
        const root = nextRoot(leaveOut);
        if (root === null) {
          if (status === 'stationary-support') {
            status = 'completed';
            continue;
          }
          break;
        }
        const candidate = [...roots];
        candidate[i] = root;
        const accepted = tryCandidate(candidate, 'coordinate', i);
        if (accepted) status = 'completed';
        improved = accepted || improved;
        if (blocked()) break;
      }
      if (blocked() || !improved) break;
    }
  }
  return {
    status,
    energyOrigin,
    energyWidth,
    greedyRoots,
    roots,
    greedyMean,
    finalMean: asEnergy(currentMean),
    finalProbabilities: current,
    momentEvaluations,
    factorEvaluations,
    updates,
  };
}
