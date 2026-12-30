import { certifyFixedIntervalGlobalCapacityGuardedSweep } from './fixed-interval-global-capacity-guarded-sweep.js';
import type {
  compileFixedIntervalGlobalCapacityGuardedLogicalSweep,
  FixedIntervalGlobalCapacityGuardedLogicalCompileRequest,
} from './fixed-interval-global-capacity-guarded-logical-compile.js';
export type FixedIntervalGlobalCapacityGuardedLogicalReport = ReturnType<
  typeof compileFixedIntervalGlobalCapacityGuardedLogicalSweep
>;
const count = (x: number) => {
  let v = 0;
  while (x) {
    x &= x - 1;
    v++;
  }
  return v;
};
/** Direct inverse character census proves each transmitted Walsh polynomial
 * equals the original Boolean truth table. Independently replay the signed
 * parity-gadget sequence and ensure every nonzero character is applied once. */
export function verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(
  input: FixedIntervalGlobalCapacityGuardedLogicalCompileRequest,
  claimed: FixedIntervalGlobalCapacityGuardedLogicalReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-global-guard-truth-table-character-and-logical-parity-replay' as const;
  if (!Number.isSafeInteger(maxReplayWork) || maxReplayWork < 1 || maxReplayWork > 20_000_000)
    throw new RangeError('Invalid higher-order logical proof replay budget');
  if (p.status !== 'compiled-exact')
    return { status: 'claimed-compilation-withheld' as const, scope, certificate: null };
  const ref = certifyFixedIntervalGlobalCapacityGuardedSweep(r);
  if (ref.certificate === null)
    return { status: 'original-guard-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    g = ref.certificate,
    n = g.variables;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  if (
    c.modelDigest !== g.modelDigest ||
    c.variables !== n ||
    JSON.stringify(c.order) !== JSON.stringify(g.order) ||
    c.segments.length !== n
  )
    return mismatch('original global-guard identity');
  let work = 0,
    h = 0,
    cx = 0,
    rz = 0,
    declaredWalshWork = 0;
  for (const [index, s] of c.segments.entries()) {
    const v = g.order[index]!,
      bit = 1 << v,
      slabs = g.globalSlabMasks.filter((m) => (m & bit) !== 0),
      neighbor = g.neighborMasks[v]!,
      union = slabs.reduce((a, m) => a | (m & ~bit), neighbor),
      expected = Array.from({ length: n }, (_, i) => i).filter((i) => (union & (1 << i)) !== 0);
    if (s.vertex !== v || JSON.stringify(s.controls) !== JSON.stringify(expected))
      return mismatch('original Boolean control population');
    const d = expected.length,
      size = 2 ** d,
      den = (1n << BigInt(d + 1)).toString();
    if (
      s.walshNumerators.length !== size ||
      s.walshNumerators.some(
        (x) =>
          typeof x !== 'string' ||
          !/^(0|-?[1-9][0-9]*)$/.test(x) ||
          x.length > 8 ||
          Math.abs(Number(x)) > size,
      )
    )
      return mismatch('invalid exact Walsh coefficient population');
    if (size * size + s.gates.length > maxReplayWork - work)
      return { status: 'logical-replay-work-exhausted' as const, scope, certificate: null };
    const coeff = s.walshNumerators.map(Number),
      local = (mask: number) =>
        expected.reduce((a, i, j) => a | ((mask & (1 << i)) !== 0 ? 1 << j : 0), 0),
      ns = local(neighbor),
      ls = slabs.map(local);
    declaredWalshWork += size * (d + 1 + Math.max(1, d) * ls.length);
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (const [subset, a] of coeff.entries()) sum += (count(x & subset) % 2 === 0 ? 1 : -1) * a;
      work += size;
      const truth = (x & ns) === 0 && !ls.some((m) => count(x & m) >= g.maxConcurrent);
      if (sum !== (truth ? size : 0))
        return mismatch('Walsh inverse differs from original global guard truth table');
    }
    const nonzero = coeff.filter((x) => x !== 0).length;
    if (nonzero === 0) {
      if (s.gates.length !== 0) return mismatch('identity guard has extra gates');
      continue;
    }
    if (s.gates.length !== 2 + nonzero + (d ? size : 0))
      return mismatch('logical segment gate cardinality');
    const indices = new Map(expected.map((x, i) => [x, i])),
      seen = new Set<number>();
    let parity = 0;
    for (const [j, gate] of s.gates.entries()) {
      work++;
      if (gate.target !== v) return mismatch('wrong logical rotation target');
      if (j === 0 || j === s.gates.length - 1) {
        if (gate.kind !== 'h') return mismatch('missing H basis change');
        h++;
        continue;
      }
      if (gate.kind === 'cx') {
        const i = indices.get(gate.control);
        if (i === undefined) return mismatch('invalid parity control');
        parity ^= 1 << i;
        cx++;
      } else if (gate.kind === 'rz') {
        if (
          seen.has(parity) ||
          coeff[parity] === 0 ||
          gate.anglePiNumerator !== String(coeff[parity]) ||
          gate.anglePiDenominator !== den
        )
          return mismatch('wrong or repeated signed Walsh rotation');
        seen.add(parity);
        rz++;
      } else return mismatch('unexpected interior basis change');
    }
    if (parity !== 0 || seen.size !== nonzero)
      return mismatch('incomplete nonzero Walsh rotations or residual parity');
  }
  const z = c.resources;
  if (
    c.walshWork !== declaredWalshWork ||
    declaredWalshWork > r.maxWalshWork ||
    z.h !== h ||
    z.cx !== cx ||
    z.rz !== rz ||
    z.total !== h + cx + rz ||
    z.total > r.maxLogicalGates ||
    z.ancillas !== 0
  )
    return mismatch('invalid global guard gate or Walsh-work resource summary');
  return {
    status: 'verified-exact-logical' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      variables: n,
      replayWork: work,
      logicalGateCount: z.total,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
