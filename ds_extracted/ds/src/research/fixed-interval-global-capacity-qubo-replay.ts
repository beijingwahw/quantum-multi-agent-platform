import { createHash } from 'node:crypto';
import { compileFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo.js';
import { verifyFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo-replay.js';
import type {
  compileFixedIntervalGlobalCapacityQubo,
  FixedIntervalGlobalCapacityQuboRequest,
} from './fixed-interval-global-capacity-qubo.js';
export type FixedIntervalGlobalCapacityQuboReport = ReturnType<
  typeof compileFixedIntervalGlobalCapacityQubo
>;
/** Independent full polynomial replay: reconstruct the original base graph,
 * active interval populations, complete bounded slack encodings and exact
 * squared penalties. No call to the global-capacity compiler is made. */
export function verifyFixedIntervalGlobalCapacityQubo(
  input: FixedIntervalGlobalCapacityQuboRequest,
  claimed: FixedIntervalGlobalCapacityQuboReport,
  maxBaseReplayWork: number,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-global-concurrency-slack-QUBO-complete-polynomial-replay' as const;
  if (
    !Number.isSafeInteger(maxReplayWork) ||
    maxReplayWork < 1 ||
    maxReplayWork > 2_000_000 ||
    !Number.isSafeInteger(r.maxConcurrent) ||
    r.maxConcurrent < 0 ||
    r.maxConcurrent > r.resources.length
  )
    throw new RangeError('Invalid global interval QUBO replay bounds');
  if (p.status !== 'certified-exact')
    return { status: 'claimed-compilation-withheld' as const, scope, certificate: null };
  const baseRequest = { ...r, maxConcurrent: r.resources.length },
    base = compileFixedIntervalConflictQubo(baseRequest);
  if (
    base.certificate === null ||
    verifyFixedIntervalConflictQubo(baseRequest, base, maxBaseReplayWork).status !==
      'verified-exact'
  )
    return { status: 'base-proof-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    b = base.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  const exactFlag = (x: unknown, expected: boolean) => x === expected;
  const digest = createHash('sha256')
    .update(
      JSON.stringify(
        r.maxConcurrent === r.resources.length
          ? [r.resources, r.tasks]
          : [r.resources, r.tasks, r.maxConcurrent],
      ),
    )
    .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.baseModelDigest !== base.modelDigest ||
    c.maxConcurrent !== r.maxConcurrent ||
    JSON.stringify(c.baseVariables) !== JSON.stringify(b.variables) ||
    JSON.stringify(c.baseConflicts) !== JSON.stringify(b.conflicts) ||
    c.expandedVariables > r.maxExpandedVariables ||
    !exactFlag(c.allGroundStatesFeasible, true) ||
    !exactFlag(p.quantumAdvantageClaimAllowed, false)
  )
    return mismatch('original base model or global capacity identity');
  const K = BigInt(r.maxConcurrent),
    penalty = b.variables.reduce((m, v) => {
      const w = -BigInt(v.linearCoefficient) + 1n;
      return w > m ? w : m;
    }, 1n);
  if (c.globalPenalty !== penalty.toString()) return mismatch('global strict deletion penalty');
  const linear = b.variables.map((v) => BigInt(v.linearCoefficient)),
    quadratic = new Map<string, bigint>();
  let constant = 0n,
    work = 0,
    constraintIndex = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === maxReplayWork) throw new Exhausted();
    work++;
  };
  const pair = (i: number, j: number, x: bigint) => {
    charge();
    if (x === 0n) return;
    const key = `${Math.min(i, j)},${Math.max(i, j)}`;
    quadratic.set(key, (quadratic.get(key) ?? 0n) + x);
  };
  try {
    for (const e of b.conflicts) pair(e.i, e.j, BigInt(e.coefficient));
    if (r.maxConcurrent < r.resources.length) {
      const starts = [...new Set(r.tasks.map((t) => t.start))].sort((a, b) => a - b),
        seen = new Set<string>();
      for (const tick of starts) {
        const active = b.variables
            .filter((v) => {
              charge();
              return v.start <= tick && v.end > tick;
            })
            .map((v) => v.i),
          key = active.join(',');
        if (active.length <= r.maxConcurrent || seen.has(key)) continue;
        seen.add(key);
        const actual = c.constraints[constraintIndex++];
        if (
          actual?.tick !== tick ||
          JSON.stringify(actual.activeVariables) !== JSON.stringify(active)
        )
          return mismatch('missing or forged active interval population');
        let covered = 0,
          slackIndex = 0;
        while (covered < r.maxConcurrent) {
          const weight = Math.min(covered + 1, r.maxConcurrent - covered),
            s = actual.slack[slackIndex++];
          if (s?.i !== linear.length || s.weight !== weight)
            return mismatch('wrong bounded slack encoding');
          linear.push(0n);
          covered += weight;
        }
        if (slackIndex !== actual.slack.length) return mismatch('extraneous slack bits');
        const terms = [
          ...active.map((i) => ({ i, w: 1n })),
          ...actual.slack.map((s) => ({ i: s.i, w: BigInt(s.weight) })),
        ];
        constant += penalty * K * K;
        for (const [i, a] of terms.entries()) {
          charge();
          linear[a.i] = linear[a.i]! + penalty * a.w * (a.w - 2n * K);
          for (let j = i + 1; j < terms.length; j++) {
            const z = terms[j]!;
            pair(a.i, z.i, 2n * penalty * a.w * z.w);
          }
        }
      }
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'polynomial-replay-work-exhausted' as const, scope, certificate: null };
    throw e;
  }
  const exactPairs = [...quadratic]
    .map(([key, value]) => {
      const [i, j] = key.split(',').map(Number);
      return { i: i!, j: j!, coefficient: value.toString() };
    })
    .sort((a, b) => a.i - b.i || a.j - b.j);
  if (
    constraintIndex !== c.constraints.length ||
    linear.length !== c.expandedVariables ||
    linear.length > r.maxExpandedVariables ||
    quadratic.size > r.maxExpandedTerms ||
    work !== c.buildWork ||
    work > r.maxBuildWork ||
    c.constant !== constant.toString() ||
    JSON.stringify(c.linear) !== JSON.stringify(linear.map(String)) ||
    JSON.stringify(c.quadratic) !== JSON.stringify(exactPairs)
  )
    return mismatch('global expanded polynomial or resource summary');
  return {
    status: 'verified-exact' as const,
    scope,
    certificate: {
      modelDigest: digest,
      maxConcurrent: r.maxConcurrent,
      variables: linear.length,
      constraints: constraintIndex,
      replayWork: work,
      allGroundStatesFeasible: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
