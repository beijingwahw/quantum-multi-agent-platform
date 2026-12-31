import { createHash } from 'node:crypto';
import {
  buildStabilizerMeasurementSubgroup,
  exactWalshTransform,
} from './stabilizer-measurement-menu.js';
export interface PooledStabilizerSchedule {
  readonly qubits: number;
  readonly observable: ReadonlyArray<{ readonly pauli: string; readonly coefficient: number }>;
  readonly scheduleId: string;
  readonly frozenAt: number;
  readonly settings: ReadonlyArray<{
    readonly id: string;
    readonly generators: readonly string[];
    readonly shots: number;
  }>;
}
export interface PooledStabilizerEvaluation {
  readonly schedule: PooledStabilizerSchedule;
  readonly frozenScheduleDigest: string;
  readonly exactStateEvidence: {
    readonly stateId: string;
    readonly evaluatedAt: number;
    readonly origin: 'declared-exact-distributions';
    readonly settings: ReadonlyArray<{
      readonly id: string;
      readonly probabilityWeights: readonly number[];
    }>;
  };
}
type F = { n: bigint; d: bigint };
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return abs(a);
}
function f(n: bigint, d: bigint): F {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
const square = (a: F) => f(a.n * a.n, a.d * a.d);
const show = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const id = (x: string) => typeof x === 'string' && x.trim().length > 0 && x.length <= 256;
const safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
const dense = (a: readonly unknown[], max: number) => {
  if (!Array.isArray(a) || a.length > max) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
function auditSchedule(r: PooledStabilizerSchedule) {
  if (
    !safe(r.qubits) ||
    r.qubits < 1 ||
    r.qubits > 12 ||
    !id(r.scheduleId) ||
    !safe(r.frozenAt) ||
    !dense(r.observable, 4096) ||
    r.observable.length < 1 ||
    !dense(r.settings, 64) ||
    r.settings.length < 1 ||
    r.settings.length * r.qubits * 2 ** r.qubits > 2_000_000
  )
    throw new RangeError('Invalid bounded pooled stabilizer schedule');
  const terms = new Map<string, bigint>(),
    seen = new Set<string>();
  let offset = 0n;
  for (const t of r.observable) {
    if (
      typeof t.pauli !== 'string' ||
      t.pauli.length !== r.qubits ||
      /[^IXYZ]/.test(t.pauli) ||
      !Number.isSafeInteger(t.coefficient) ||
      seen.has(t.pauli)
    )
      throw new RangeError('Invalid or duplicate observable term');
    seen.add(t.pauli);
    if (t.pauli === 'I'.repeat(r.qubits)) offset = BigInt(t.coefficient);
    else if (t.coefficient !== 0) terms.set(t.pauli, BigInt(t.coefficient));
  }
  const ids = new Set<string>(),
    hits = new Map<string, bigint>();
  const settings = r.settings.map((s) => {
    if (!id(s.id) || ids.has(s.id) || !safe(s.shots) || s.shots === 0 || !dense(s.generators, 12))
      throw new RangeError('Invalid or duplicate pooled setting');
    ids.add(s.id);
    const subgroup = buildStabilizerMeasurementSubgroup(r.qubits, s.generators);
    for (const p of subgroup)
      if (terms.has(p.word)) hits.set(p.word, (hits.get(p.word) ?? 0n) + BigInt(s.shots));
    return { ...s, subgroup };
  });
  return {
    terms,
    offset,
    hits,
    settings,
    digest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
  };
}
export function freezePooledStabilizerSchedule(r: PooledStabilizerSchedule) {
  const a = auditSchedule(r);
  return {
    scheduleDigest: a.digest,
    totalShots: a.settings.reduce((v, s) => v + BigInt(s.shots), 0n).toString(),
    coverage: [...a.terms].map(([pauli]) => ({
      pauli,
      hits: (a.hits.get(pauli) ?? 0n).toString(),
    })),
  };
}
/** arXiv:2407.19499v3 Appendix IX (S34): extend fixed pooled-hit scores
 * to complete signed stabilizer bases with exactly declared population
 * distributions. Compute every within-shot covariance by squaring the
 * complete score, never assume independently measured commuting terms.
 * Retrospective evaluation only; overlapping subgroup moments must agree.
 * Agreement is necessary, not a global quantum-state positivity certificate.
 * Independent copies and common state are explicit model assumptions. */
export function evaluatePooledStabilizerVariance(r: PooledStabilizerEvaluation) {
  const a = auditSchedule(r.schedule),
    e = r.exactStateEvidence;
  if (
    a.digest !== r.frozenScheduleDigest ||
    !id(e.stateId) ||
    !['declared-exact-distributions'].includes(e.origin) ||
    !safe(e.evaluatedAt) ||
    e.evaluatedAt <= r.schedule.frozenAt ||
    !dense(e.settings, 64) ||
    e.settings.length !== a.settings.length
  )
    throw new RangeError('Unmatched frozen schedule or retrospective population evidence');
  const evidence = new Map(e.settings.map((s) => [s.id, s.probabilityWeights]));
  if (evidence.size !== e.settings.length || a.settings.some((s) => !evidence.has(s.id)))
    throw new RangeError('Unmatched population setting identity');
  let common = 1n;
  for (const h of a.hits.values()) common = (common / gcd(common, h)) * h;
  const knownMoments = new Map<string, F>();
  let variance = f(0n, 1n),
    mean = f(a.offset, 1n),
    independentMarginalVariance = f(0n, 1n);
  const rows = a.settings.map((s) => {
    const raw = evidence.get(s.id)!;
    if (!dense(raw, 4096) || raw.length !== s.subgroup.length || raw.some((v) => !safe(v)))
      throw new RangeError('Invalid exact population weights');
    const weights = raw.map(BigInt),
      total = weights.reduce((x, y) => x + y, 0n);
    if (total === 0n) throw new RangeError('Empty exact population distribution');
    const moments = exactWalshTransform(weights);
    const coefs = s.subgroup.map((p, i) => {
      const m = f(p.sign * moments[i]!, total),
        prior = knownMoments.get(p.word);
      if (prior && (prior.n !== m.n || prior.d !== m.d))
        throw new RangeError('Inconsistent common-state overlapping Pauli moments');
      knownMoments.set(p.word, m);
      const hit = a.hits.get(p.word);
      if (hit === undefined) return 0n;
      const c = a.terms.get(p.word)!;
      // Diagnostic only: this intentionally omits within-shot covariance.
      independentMarginalVariance = add(
        independentMarginalVariance,
        f(BigInt(s.shots) * c * c * (m.d * m.d - m.n * m.n), hit * hit * m.d * m.d),
      );
      return c * p.sign * (common / hit);
    });
    const scores = exactWalshTransform(coefs);
    const first = scores.reduce((v, x, i) => v + x * weights[i]!, 0n),
      second = scores.reduce((v, x, i) => v + x * x * weights[i]!, 0n);
    const settingVariance = f(
      BigInt(s.shots) * (second * total - first * first),
      total * total * common * common,
    );
    variance = add(variance, settingVariance);
    mean = add(mean, f(BigInt(s.shots) * first, total * common));
    return { id: s.id, shots: s.shots, varianceContribution: show(settingVariance) };
  });
  const omitted = [...a.terms].filter(([word]) => !a.hits.has(word));
  const biasBound = omitted.reduce((v, [, c]) => v + abs(c), 0n);
  return {
    scheduleDigest: a.digest,
    evidenceDigest: createHash('sha256').update(JSON.stringify(e)).digest('hex'),
    stateId: e.stateId,
    rows,
    representedMean: show(mean),
    exactConditionalVariance: show(variance),
    diagonalOnlyVarianceDiagnostic: show(independentMarginalVariance),
    omittedTerms: omitted.map(([pauli, coef]) => ({ pauli, coefficient: coef.toString() })),
    arbitraryStateBiasUpper: biasBound.toString(),
    conditionalMseUpper: show(add(variance, square(f(biasBound, 1n)))),
    exactReconstruction: omitted.length === 0,
    scope:
      'retrospective-declared-population-independent-copies-not-global-state-certificate' as const,
  };
}
