import { createHash } from 'node:crypto';
import {
  planStabilizerDiagonalMeasurements,
  type StabilizerDiagonalPlanRequest,
} from './stabilizer-diagonal-plan.js';
import {
  planSharedMeasurementBudget,
  type MeasurementGroupForecast,
} from './shared-measurement-budget.js';
type Candidate = StabilizerDiagonalPlanRequest['candidates'][number];
export interface TimedStabilizerMeasurementRequest {
  readonly qubits: number;
  readonly observable: StabilizerDiagonalPlanRequest['observable'];
  readonly timeBudgetTicks: number;
  readonly maxTwoQubitDepth: number;
  readonly maxTwoQubitGatesPerRun: number;
  readonly forecastId: string;
  readonly candidates: ReadonlyArray<{
    readonly candidate: Candidate;
    readonly resources: ReadonlyArray<{
      readonly settingId: string;
      readonly setupTicks: number;
      readonly attemptTicks: number;
      readonly maxAttempts: number;
      readonly twoQubitDepth: number;
      readonly twoQubitGates: number;
    }>;
  }>;
}
const safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
const dense = (a: readonly unknown[], limit: number) => {
  if (!Array.isArray(a) || a.length > limit) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
const validId = (id: string) => typeof id === 'string' && id.trim().length > 0 && id.length <= 256;
const fracCompare = (
  a: { numerator: string; denominator: string },
  b: { numerator: string; denominator: string },
) => BigInt(a.numerator) * BigInt(b.denominator) - BigInt(b.numerator) * BigInt(a.denominator);
/** arXiv:2407.19499v3 future hardware-weighted objectives, finite stabilizer
 * special case: verify reconstruction, charge fixed setting setup once, and
 * solve the exact finite-time integer variance/bias problem with the existing
 * independent complete-attempt resource planner, not by minimum setting count.
 * Resource timings and gate metrics are declared forecasts, not measurements. */
export function planTimedStabilizerMeasurements(r: TimedStabilizerMeasurementRequest) {
  if (
    !safe(r.qubits) ||
    r.qubits < 1 ||
    r.qubits > 12 ||
    !safe(r.timeBudgetTicks) ||
    r.timeBudgetTicks < 1 ||
    r.timeBudgetTicks > 4096 ||
    !safe(r.maxTwoQubitDepth) ||
    !safe(r.maxTwoQubitGatesPerRun) ||
    !dense(r.candidates, 8) ||
    r.candidates.length < 1 ||
    r.candidates.length > 8 ||
    !validId(r.forecastId) ||
    !dense(r.observable, 4096)
  )
    throw new RangeError('Invalid bounded timed measurement request');
  const ids = new Set<string>();
  const targetDigest = createHash('sha256')
    .update(
      JSON.stringify({
        qubits: r.qubits,
        observable: [...r.observable].sort((a, b) =>
          a.pauli < b.pauli ? -1 : a.pauli > b.pauli ? 1 : 0,
        ),
      }),
    )
    .digest('hex');
  const rows = r.candidates.map((c) => {
    if (
      !dense(c.candidate.settings, 64) ||
      !dense(c.resources, 64) ||
      !validId(c.candidate.id) ||
      c.candidate.settings.some(
        (s) => !validId(s.id) || !dense(s.generators, 12) || !dense(s.diagonalValues, 4096),
      )
    )
      throw new RangeError('Invalid timed measurement candidate');
    if (ids.has(c.candidate.id)) throw new RangeError('Duplicate candidate');
    ids.add(c.candidate.id);
    const reconstructed = planStabilizerDiagonalMeasurements({
      qubits: r.qubits,
      observable: r.observable,
      totalShots: 64,
      maxAllocationIterations: 1000,
      candidates: [c.candidate],
    });
    const audit = reconstructed.candidates[0]!;
    const byId = new Map(c.resources.map((v) => [v.settingId, v]));
    if (
      byId.size !== c.resources.length ||
      byId.size !== c.candidate.settings.length ||
      c.candidate.settings.some((v) => !byId.has(v.id)) ||
      c.resources.some(
        (v) =>
          ![v.setupTicks, v.attemptTicks, v.maxAttempts, v.twoQubitDepth, v.twoQubitGates].every(
            safe,
          ) ||
          v.attemptTicks < 1 ||
          v.attemptTicks > 4096 ||
          v.maxAttempts < 1 ||
          v.maxAttempts > 256,
      )
    )
      throw new RangeError('Incomplete or invalid declared setting resource profile');
    const active = audit.allocation!.settings.filter((s) => BigInt(s.range) > 0n);
    if (active.length > 8)
      throw new RangeError('Timed measurement planner supports at most eight active settings');
    const scoreScale = 2 * 2 ** r.qubits,
      scale = BigInt(scoreScale);
    const bn = BigInt(audit.arbitraryStateBiasUpper.numerator) * scale,
      bd = BigInt(audit.arbitraryStateBiasUpper.denominator);
    if (bn % bd !== 0n || bn / bd > BigInt(Number.MAX_SAFE_INTEGER))
      throw new RangeError('Residual bound outside exact fixed-point resource model');
    let setup = 0;
    const resourceFeasible = active.every((s) => {
      const p = byId.get(s.sourceSettingIds[0]!)!;
      return p.twoQubitDepth <= r.maxTwoQubitDepth && p.twoQubitGates <= r.maxTwoQubitGatesPerRun;
    });
    const groups: MeasurementGroupForecast[] = active.map((s, i) => {
      const p = byId.get(s.sourceSettingIds[0]!)!;
      for (const sourceId of s.sourceSettingIds) {
        const v = byId.get(sourceId)!;
        if (
          v.setupTicks !== p.setupTicks ||
          v.attemptTicks !== p.attemptTicks ||
          v.maxAttempts !== p.maxAttempts ||
          v.twoQubitDepth !== p.twoQubitDepth ||
          v.twoQubitGates !== p.twoQubitGates
        )
          throw new RangeError('Merged basis resource profiles disagree');
      }
      setup += p.setupTicks;
      if (!Number.isSafeInteger(setup))
        throw new RangeError('Setting setup tick sum exceeds safe range');
      const a = (BigInt(s.range) * scale) / 2n,
        v = a * a;
      if (v > BigInt(Number.MAX_SAFE_INTEGER))
        throw new RangeError('Range-squared variance exceeds exact fixed-point resource domain');
      return {
        id: p.settingId,
        recipes: [
          {
            id: 'direct',
            mode: 'direct',
            biasNumerator: i === 0 ? Number(bn / bd) : 0,
            streams: [
              {
                id: 'attempt',
                fragmentTicks: [p.attemptTicks],
                varianceNumerator: Number(v),
                maxAttempts: p.maxAttempts,
              },
            ],
          },
        ],
      };
    });
    const remaining = r.timeBudgetTicks - setup;
    if (!resourceFeasible || remaining < active.length)
      return {
        id: c.candidate.id,
        status: 'resource-infeasible' as const,
        setupTicks: setup,
        plan: null,
        mse: null,
      };
    if (active.length === 0) {
      const a = audit.arbitraryStateBiasUpper;
      return {
        id: c.candidate.id,
        status: 'constant-no-shots' as const,
        setupTicks: 0,
        plan: null,
        mse: {
          numerator: (BigInt(a.numerator) ** 2n).toString(),
          denominator: (BigInt(a.denominator) ** 2n).toString(),
        },
      };
    }
    const report = planSharedMeasurementBudget({
      targetDigest,
      forecastId: r.forecastId,
      origin: 'frozen-forecast',
      scoreScale,
      timeBudgetTicks: remaining,
      groups,
    });
    return {
      id: c.candidate.id,
      status: report.best
        ? ('feasible-exact-time-plan' as const)
        : ('resource-infeasible' as const),
      setupTicks: setup,
      plan: report.best,
      mse: report.best?.exactMse ?? null,
    };
  });
  const valid = rows
    .filter((v) => v.mse !== null)
    .sort((a, b) => {
      const d = fracCompare(a.mse!, b.mse!);
      return d < 0n ? -1 : d > 0n ? 1 : a.id < b.id ? -1 : 1;
    });
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    timeBudgetTicks: r.timeBudgetTicks,
    forecastId: r.forecastId,
    targetDigest,
    candidates: rows,
    selectedCandidate: valid[0]?.id ?? null,
    scope:
      'verified-stabilizer-decomposition-declared-time-and-gate-profile-exact-integer-mse-proxy' as const,
  };
}
