/** Conservative tied-parameter interval propagation from fixed-patch syndrome counts. */
import { createHash } from 'node:crypto';
import {
  evaluatePatchNoiseIdentifiability,
  type PatchNoiseIdentifiabilityRequest,
  type PatchNoiseIdentifiabilityReport,
} from './patch-noise-identifiability.js';
import {
  boundPatchNoiseMoments,
  type PatchNoiseMomentReport,
  type PatchSyndromeCount,
} from './patch-noise-moments.js';
export interface PatchNoiseObservation {
  readonly patchId: string;
  readonly counts: readonly PatchSyndromeCount[];
}
export interface PatchNoiseParameterBoundsRequest {
  readonly contextId: string;
  readonly model: PatchNoiseIdentifiabilityRequest;
  readonly observations: readonly PatchNoiseObservation[];
  readonly confidence: number;
  readonly maxPropagationWork: number;
  readonly maxPropagationPasses: number;
}
export interface PatchNoiseParameterInterval {
  readonly parameterId: string;
  readonly logRateLower: number;
  /** null is unbounded in log rate; probability upper endpoint is then the open physical limit 1/2. */
  readonly logRateUpper: number | null;
  readonly probabilityInterval: readonly [number, number];
}
export interface PatchNoiseParameterBoundsReport {
  readonly status: 'intervals' | 'unresolved-moment' | 'inconsistent-evidence' | 'budget-exceeded';
  readonly contextId: string;
  readonly layoutDigest: string;
  readonly evidenceDigest: string;
  readonly confidence: number;
  readonly perPatchConfidence: number;
  readonly structural: PatchNoiseIdentifiabilityReport;
  readonly patchReports: readonly PatchNoiseMomentReport[];
  readonly passes: number;
  readonly work: number;
  readonly propagationConverged: boolean;
  readonly intervals: readonly PatchNoiseParameterInterval[] | null;
  readonly reason?: string;
}
interface Row {
  readonly terms: ReadonlyArray<readonly [number, number]>;
  readonly lo: number;
  readonly hi: number;
}
const PAD = 128 * Number.EPSILON,
  cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
class Budget extends Error {}
function key(s: readonly string[]): string {
  return JSON.stringify([...s].sort(cmp));
}
function digest(x: unknown): string {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}
/** Each exact population patch log rate is a nonnegative weighted sum of
 * tied transformed mechanism parameters. Allocate a single confidence budget
 * across the fixed patch list, then conservatively propagate the resulting
 * row intervals. The intersection is an enclosure, not a solved tight LP,
 * a maximum-likelihood fit, or a guarantee that the independent DEM is true.
 * Full structural rank is reported independently of finite-shot widths. */
export function boundPatchNoiseParameters(
  request: PatchNoiseParameterBoundsRequest,
): PatchNoiseParameterBoundsReport {
  const { contextId, model, confidence, maxPropagationWork, maxPropagationPasses } = request;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isFinite(confidence) ||
    confidence <= 0 ||
    confidence >= 1 ||
    !Number.isSafeInteger(maxPropagationWork) ||
    maxPropagationWork < 1 ||
    maxPropagationWork > 10_000_000 ||
    !Number.isSafeInteger(maxPropagationPasses) ||
    maxPropagationPasses < 1 ||
    maxPropagationPasses > 100 ||
    model.patches.length < 1 ||
    model.patches.length > 256 ||
    model.mechanisms.length > 4096 ||
    model.patches.some((p) => p.detectorIds.length < 1 || p.detectorIds.length > 12)
  )
    throw new RangeError('Invalid bounded patch parameter confidence request');
  const patchCount = model.patches.length;
  // Round the per-patch confidence upward; refuse a value that rounds to one.
  const perPatchConfidence = 1 - (1 - confidence) / patchCount + Number.EPSILON / 2;
  if (!(perPatchConfidence < 1 && perPatchConfidence > 0))
    throw new RangeError('Per-patch confidence cannot be represented');
  const structural = evaluatePatchNoiseIdentifiability(model);
  const patches = [...model.patches].sort((a, b) => cmp(a.id, b.id));
  const obs = new Map<string, PatchNoiseObservation>();
  for (const o of request.observations) {
    if (obs.has(o.patchId)) throw new RangeError('Duplicate patch observation');
    obs.set(o.patchId, o);
  }
  if (obs.size !== patchCount || patches.some((p) => !obs.has(p.id)))
    throw new RangeError('Patch observations must match the declared layout');
  const mechanismOrder = [...model.mechanisms].sort((a, b) => cmp(a.id, b.id));
  const layoutDigest = digest({
    detectors: [...model.detectorIds].sort(cmp),
    assumption: model.assumption,
    mechanisms: mechanismOrder.map((m) => ({
      id: m.id,
      parameterId: m.parameterId,
      detectors: [...m.detectorIds].sort(cmp),
    })),
    patches: patches.map((p) => ({ id: p.id, detectors: p.detectorIds })),
  });
  const evidenceDigest = digest({
    layoutDigest,
    contextId,
    confidence,
    counts: patches.map((p) => ({
      patchId: p.id,
      counts: [...obs.get(p.id)!.counts]
        .sort((a, b) => cmp(a.word, b.word))
        .map((x) => ({ word: x.word, count: x.count })),
    })),
  });
  let work = 0,
    passes = 0;
  const patchReports: PatchNoiseMomentReport[] = [];
  const common = () => ({
    contextId,
    layoutDigest,
    evidenceDigest,
    confidence,
    perPatchConfidence,
    structural,
    patchReports,
    passes,
    work,
  });
  const reject = (
    status: Exclude<PatchNoiseParameterBoundsReport['status'], 'intervals'>,
    reason: string,
  ): PatchNoiseParameterBoundsReport => ({
    ...common(),
    status,
    reason,
    propagationConverged: false,
    intervals: null,
  });
  const reserve = (amount: number) => {
    if (work + amount > maxPropagationWork) throw new Budget();
    work += amount;
  };
  const index = new Map(structural.parameterOrder.map((id, i) => [id, i])),
    rows: Row[] = [];
  try {
    for (const patch of patches) {
      reserve(2 ** patch.detectorIds.length * (1 + patch.detectorIds.length));
      const report = boundPatchNoiseMoments({
        contextId,
        patchId: patch.id,
        detectors: patch.detectorIds,
        counts: obs.get(patch.id)!.counts,
        confidence: perPatchConfidence,
      });
      patchReports.push(report);
      if (report.status !== 'bounded')
        return reject(
          report.status,
          'Patch ' + patch.id + ' could not certify positive effective-rate moments',
        );
      const declared = new Set(patch.detectorIds),
        groups = new Map<string, Map<number, number>>();
      for (const m of mechanismOrder) {
        reserve(1 + m.detectorIds.length);
        const restricted = m.detectorIds.filter((d) => declared.has(d));
        if (restricted.length === 0) continue;
        const k = key(restricted),
          row = groups.get(k) ?? new Map<number, number>(),
          i = index.get(m.parameterId)!;
        row.set(i, (row.get(i) ?? 0) + 1);
        groups.set(k, row);
      }
      for (const rate of report.effectiveMechanisms!) {
        const terms = groups.get(key(rate.support)),
          [lo, hi] = rate.logRateInterval;
        if (terms === undefined) {
          if (lo > PAD)
            return reject(
              'inconsistent-evidence',
              'Unmodeled restricted support in patch ' + patch.id,
            );
          continue;
        }
        rows.push({ terms: [...terms].sort(([a], [b]) => a - b), lo, hi });
      }
    }
    const lower = structural.parameterOrder.map(() => 0),
      upper = structural.parameterOrder.map(() => Infinity);
    const outward = (v: number, count = 1) => PAD * Math.max(1, Math.abs(v)) * (count + 1);
    for (const row of rows)
      for (const [i, a] of row.terms) {
        reserve(1);
        const raw = row.hi / a;
        upper[i] = Math.min(upper[i]!, raw + outward(raw));
      }
    function sum(
      row: Row,
      values: readonly number[],
      isLower: boolean,
      except: number | null,
    ): number {
      reserve(row.terms.length);
      let total = 0,
        count = 0;
      for (const [i, a] of row.terms) {
        if (i === except) continue;
        total += a * values[i]!;
        count++;
      }
      if (!Number.isFinite(total)) return Infinity;
      const pad = outward(total, count);
      return isLower ? Math.max(0, total - pad) : total + pad;
    }
    let converged = false;
    for (let pass = 0; pass < maxPropagationPasses; pass++) {
      passes++;
      let changed = false;
      for (const row of rows) {
        if (sum(row, upper, false, null) < row.lo || sum(row, lower, true, null) > row.hi)
          return reject('inconsistent-evidence', 'Inconsistent tied noise interval constraints');
        for (const [i, a] of row.terms) {
          const otherLo = sum(row, lower, true, i),
            otherHi = sum(row, upper, false, i);
          const rawUpper = (row.hi - otherLo) / a,
            candidateUpper = rawUpper + outward(rawUpper, row.terms.length);
          const rawLower = (row.lo - otherHi) / a,
            candidateLower = Number.isFinite(rawLower)
              ? Math.max(0, rawLower - outward(rawLower, row.terms.length))
              : 0;
          if (candidateUpper < lower[i]! || candidateLower > upper[i]!)
            return reject('inconsistent-evidence', 'Inconsistent tied parameter bounds');
          if (candidateUpper < upper[i]! && upper[i]! - candidateUpper > PAD) {
            upper[i] = Math.max(0, candidateUpper);
            changed = true;
          }
          if (candidateLower > lower[i]! && candidateLower - lower[i]! > PAD) {
            lower[i] = candidateLower;
            changed = true;
          }
        }
      }
      if (!changed) {
        converged = true;
        break;
      }
    }
    // Check all rows again after the final update. Never declare tightness.
    for (const row of rows)
      if (sum(row, upper, false, null) < row.lo || sum(row, lower, true, null) > row.hi)
        return reject('inconsistent-evidence', 'Inconsistent final tied interval constraints');
    return {
      ...common(),
      status: 'intervals',
      propagationConverged: converged,
      intervals: structural.parameterOrder.map((parameterId, i) => {
        const lo = lower[i]!,
          hi = upper[i]!;
        return {
          parameterId,
          logRateLower: lo,
          logRateUpper: Number.isFinite(hi) ? hi : null,
          probabilityInterval: [
            Math.max(0, -0.5 * Math.expm1(-lo) - PAD),
            Number.isFinite(hi) ? Math.min(0.5, -0.5 * Math.expm1(-hi) + PAD) : 0.5,
          ],
        };
      }),
    };
  } catch (e) {
    if (e instanceof Budget)
      return reject('budget-exceeded', 'Patch or interval propagation work budget exhausted');
    throw e;
  }
}
