import { certifyFixedIntervalGlobalCapacityGuardedSweep } from './fixed-interval-global-capacity-guarded-sweep.js';
import type {
  compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep,
  FixedIntervalGlobalCapacityGuardedCleanAncillaCompileRequest,
} from './fixed-interval-global-capacity-guarded-clean-ancilla-compile.js';
import type { IntervalGuardedAncillaGate } from './fixed-interval-guarded-clean-ancilla-compile.js';
export type FixedIntervalGlobalCapacityGuardedCleanAncillaReport = ReturnType<
  typeof compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep
>;
const count = (x: number) => {
  let k = 0;
  while (x) {
    x &= x - 1;
    k++;
  }
  return k;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Independently evaluate the actual reversible prefix on every classical
 * control pattern. Verify the computed predicate equals the original guard,
 * scratch remains clean, the exact controlled rotation is correct, and the
 * inverse suffix restores every input and ancillary coordinate. */
export function verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(
  input: FixedIntervalGlobalCapacityGuardedCleanAncillaCompileRequest,
  claimed: FixedIntervalGlobalCapacityGuardedCleanAncillaReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-global-guard-actual-reversible-predicate-truth-table-and-uncompute-proof' as const;
  if (!Number.isSafeInteger(maxReplayWork) || maxReplayWork < 1 || maxReplayWork > 20_000_000)
    throw new RangeError('Invalid global clean ancillary replay budget');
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
    c.dataQubits !== n ||
    !same(c.order, g.order) ||
    c.segments.length !== n ||
    !Number.isSafeInteger(c.cleanAncillas) ||
    c.cleanAncillas < 0 ||
    c.cleanAncillas > r.maxCleanAncillas
  )
    return mismatch('original model or clean ancilla identity');
  const resources = { h: 0, x: 0, cx: 0, ccx: 0, quarterRz: 0, halfRz: 0, total: 0 };
  let work = 0,
    truthWork = 0,
    peak = 0;
  for (const [i, s] of c.segments.entries()) {
    const v = g.order[i]!,
      vb = 1 << v,
      slabs = g.globalSlabMasks.filter((m) => (m & vb) !== 0),
      neighbor = g.neighborMasks[v]!,
      union = slabs.reduce((m, s) => m | (s & ~vb), neighbor),
      expected = Array.from({ length: n }, (_, j) => j).filter((j) => (union & (1 << j)) !== 0),
      d = expected.length,
      size = 2 ** d;
    if (
      s.vertex !== v ||
      !same(s.controls, expected) ||
      !Number.isSafeInteger(s.rotationOffset) ||
      !Number.isSafeInteger(s.rotationLength) ||
      s.rotationOffset < 0 ||
      s.rotationLength < 0 ||
      s.gates.length !== 2 * s.rotationOffset + s.rotationLength
    )
      return mismatch('original control population or reversible segment boundaries');
    const prefix = s.gates.slice(0, s.rotationOffset),
      rotation = s.gates.slice(s.rotationOffset, s.rotationOffset + s.rotationLength),
      suffix = s.gates.slice(s.rotationOffset + s.rotationLength),
      predicate = s.predicate;
    if (!same([...prefix].reverse(), suffix))
      return mismatch('missing exact inverse predicate computation');
    const local = (mask: number) =>
        expected.reduce((z, w, j) => z | ((mask & (1 << w)) !== 0 ? 1 << j : 0), 0),
      ns = local(neighbor),
      ls = slabs.map(local);
    truthWork += size * (1 + Math.max(1, d) * ls.length);
    const charge =
      size * (prefix.length * 2 + Math.max(1, d) * ls.length + n + c.cleanAncillas + 1) +
      s.gates.length;
    if (work + charge > maxReplayWork)
      return { status: 'predicate-replay-work-exhausted' as const, scope, certificate: null };
    work += charge;
    const allowed = new Set([
      ...expected,
      ...Array.from({ length: c.cleanAncillas }, (_, j) => n + j),
    ]);
    for (const gate of prefix) {
      if (gate.kind !== 'x' && gate.kind !== 'ccx')
        return mismatch('nonclassical predicate prefix gate');
      if (!allowed.has(gate.target) || gate.target === v)
        return mismatch('predicate targets unrelated data coordinate');
      if (
        gate.kind === 'ccx' &&
        (!allowed.has(gate.first) ||
          !allowed.has(gate.second) ||
          new Set([gate.first, gate.second, gate.target]).size !== 3)
      )
        return mismatch('invalid predicate conjunction operands');
    }
    const truePatterns: number[] = [],
      falsePatterns: number[] = [];
    for (let x = 0; x < size; x++) {
      const truth = (x & ns) === 0 && !ls.some((m) => count(x & m) >= g.maxConcurrent);
      (truth ? truePatterns : falsePatterns).push(x);
      const wires = Array<number>(n + c.cleanAncillas).fill(0);
      for (const [j, control] of expected.entries()) wires[control] = (x & (1 << j)) !== 0 ? 1 : 0;
      const original = [...wires];
      const apply = (gate: IntervalGuardedAncillaGate) => {
        if (gate.kind === 'x') wires[gate.target] = 1 - wires[gate.target]!;
        else if (gate.kind === 'ccx')
          wires[gate.target] = wires[gate.target]! ^ (wires[gate.first]! & wires[gate.second]!);
      };
      for (const gate of prefix) apply(gate);
      if (s.mode === 'identity') {
        if (truth || prefix.length !== 0 || rotation.length !== 0 || predicate !== null)
          return mismatch('incorrect constant-false guard');
      } else if (s.mode === 'unconditional') {
        if (!truth || prefix.length !== 0 || predicate !== null)
          return mismatch('incorrect constant-true guard');
      } else {
        if (predicate === null || !allowed.has(predicate) || Boolean(wires[predicate]) !== truth)
          return mismatch('actual reversible predicate disagrees with original truth table');
        if (
          s.mode === 'minterms' &&
          (predicate < n || expected.some((w) => wires[w] !== original[w]))
        )
          return mismatch('predicate computation changed original controls');
        for (let w = n; w < wires.length; w++)
          if (w !== predicate && wires[w] !== 0)
            return mismatch('conjunction scratch not clean at rotation');
      }
      for (const gate of suffix) apply(gate);
      if (wires.some((value, j) => value !== original[j]))
        return mismatch('predicate uncompute does not restore original inputs');
    }
    let expectedRotation: IntervalGuardedAncillaGate[] = [];
    if (s.mode === 'unconditional')
      expectedRotation = [
        { kind: 'h', target: v },
        { kind: 'rz', target: v, anglePiNumerator: 1, anglePiDenominator: 2 },
        { kind: 'h', target: v },
      ];
    else if (s.mode !== 'identity') {
      if (predicate === null) return mismatch('missing predicate control');
      expectedRotation = [
        { kind: 'h', target: v },
        { kind: 'rz', target: v, anglePiNumerator: 1, anglePiDenominator: 4 },
        { kind: 'cx', control: predicate, target: v },
        { kind: 'rz', target: v, anglePiNumerator: -1, anglePiDenominator: 4 },
        { kind: 'cx', control: predicate, target: v },
        { kind: 'h', target: v },
      ];
    }
    if (!same(rotation, expectedRotation)) return mismatch('wrong exact controlled rotation');
    const expectedMode =
        truePatterns.length === 0
          ? 'identity'
          : falsePatterns.length === 0
            ? 'unconditional'
            : d === 1
              ? 'single'
              : 'minterms',
      complement = expectedMode === 'minterms' && falsePatterns.length < truePatterns.length,
      patterns =
        expectedMode === 'identity' || expectedMode === 'unconditional'
          ? []
          : complement
            ? falsePatterns
            : truePatterns;
    if (s.mode !== expectedMode || s.complement !== complement || !same(s.patterns, patterns))
      return mismatch('forged reversible predicate synthesis metadata');
    for (const gate of s.gates) {
      resources.total++;
      const wires =
        gate.kind === 'ccx'
          ? [gate.target, gate.first, gate.second]
          : gate.kind === 'cx'
            ? [gate.target, gate.control]
            : [gate.target];
      for (const w of wires) if (w >= n) peak = Math.max(peak, w - n + 1);
      if (gate.kind === 'rz') {
        if (gate.anglePiDenominator === 4) resources.quarterRz++;
        else resources.halfRz++;
      } else resources[gate.kind]++;
    }
  }
  if (
    peak !== c.cleanAncillas ||
    truthWork !== c.truthWork ||
    truthWork > r.maxTruthWork ||
    resources.total > r.maxLogicalGates ||
    !same(resources, c.resources)
  )
    return mismatch('invalid clean predicate resource summary');
  return {
    status: 'verified-exact-logical' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      dataQubits: n,
      cleanAncillas: peak,
      replayWork: work,
      logicalGateCount: resources.total,
      ancillasRestored: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
