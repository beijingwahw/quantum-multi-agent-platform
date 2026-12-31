import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type { ShorConventionalGate } from './shor-conventional-coherent-circuit.js';
import type {
  ShorConventionalCoherentFaultAuditRequest,
  certifyShorConventionalCoherentFaultAudit,
} from './shor-conventional-coherent-fault-audit.js';
export type ShorConventionalCoherentFaultAuditReport = ReturnType<
  typeof certifyShorConventionalCoherentFaultAudit
>;
type Pauli = 'I' | 'X' | 'Y' | 'Z';
const P: readonly Pauli[] = ['I', 'X', 'Y', 'Z'];
type Amp = { re: number; im: number };
type Paths = Map<number, Amp>;
function accumulate(dst: Paths, index: number, re: number, im: number) {
  const old = dst.get(index);
  if (old) {
    re += old.re;
    im += old.im;
  }
  if (re || im) dst.set(index, { re, im });
  else dst.delete(index);
}
function step(src: Paths, gate: ShorConventionalGate): Paths {
  const out: Paths = new Map();
  for (const [k, a] of src) {
    if (gate.kind === 'h') {
      const p = 1 << gate.qubit,
        s = k & p ? -1 : 1;
      accumulate(out, k & ~p, a.re, a.im);
      accumulate(out, k | p, s * a.re, s * a.im);
    } else {
      let index = k;
      if (gate.kind === 'x') index ^= 1 << gate.qubit;
      else if (gate.kind === 'cx' && (k >> gate.control) & 1) index ^= 1 << gate.target;
      else if (gate.kind === 'ccx' && gate.controls.every((q) => ((k >> q) & 1) !== 0))
        index ^= 1 << gate.target;
      else if (gate.kind === 'prepare-zero' && (k >> gate.qubit) & 1)
        throw new Error('Independent conventional Shor fresh-preparation invariant');
      accumulate(out, index, a.re, a.im);
    }
  }
  return out;
}
function inject(src: Paths, q: number, p: Pauli): Paths {
  const out: Paths = new Map();
  for (const [k, a] of src) {
    const sign = (k >> q) & 1 ? -1 : 1,
      flip = k ^ (1 << q);
    if (p === 'I') accumulate(out, k, a.re, a.im);
    else if (p === 'Z') accumulate(out, k, sign * a.re, sign * a.im);
    else if (p === 'X') accumulate(out, flip, a.re, a.im);
    else accumulate(out, flip, -sign * a.im, sign * a.re);
  }
  return out;
}
function fixedCircuit(cancel: boolean) {
  const cx = (control: number, target: number): ShorConventionalGate => ({
      kind: 'cx',
      control,
      target,
    }),
    h = (qubit: number): ShorConventionalGate => ({ kind: 'h', qubit }),
    x = (qubit: number): ShorConventionalGate => ({ kind: 'x', qubit }),
    ccx = (a: number, b: number, target: number): ShorConventionalGate => ({
      kind: 'ccx',
      controls: [a, b],
      target,
    });
  const encoder = [
      cx(0, 3),
      cx(0, 6),
      h(0),
      h(3),
      h(6),
      cx(0, 1),
      cx(0, 2),
      cx(3, 4),
      cx(3, 5),
      cx(6, 7),
      cx(6, 8),
    ],
    recovery: ShorConventionalGate[] = Array.from({ length: 8 }, (_, i) => ({
      kind: 'prepare-zero',
      qubit: 9 + i,
    }));
  function append(a: number, b: number, c: number, u: number, v: number) {
    recovery.push(
      cx(a, u),
      cx(b, u),
      cx(b, v),
      cx(c, v),
      x(v),
      ccx(u, v, a),
      x(v),
      ccx(u, v, b),
      x(u),
      ccx(u, v, c),
      x(u),
      cx(c, v),
      cx(b, v),
      cx(b, u),
      cx(a, u),
    );
  }
  append(0, 1, 2, 9, 10);
  append(3, 4, 5, 11, 12);
  append(6, 7, 8, 13, 14);
  recovery.push(cx(0, 2), cx(0, 1), cx(3, 5), cx(3, 4), cx(6, 8), cx(6, 7), h(0), h(3), h(6));
  append(0, 3, 6, 15, 16);
  if (!cancel) for (let i = 0; i < 2; i++) recovery.push(h(0), h(3), h(6));
  recovery.push(cx(0, 6), cx(0, 3));
  return { encoder, recovery };
}
type Branches = readonly [Paths, Paths];
const stepBoth = (s: Branches, g: ShorConventionalGate): Branches => [step(s[0], g), step(s[1], g)];
const injectBoth = (s: Branches, q: number, p: Pauli): Branches => [
  inject(s[0], q, p),
  inject(s[1], q, p),
];
/** Unlike the producer's reference-register representation, reconstruct
 * the Choi fidelity from two separately propagated logical basis inputs. */
function entanglementFidelity(s: Branches, norm: number, b: number) {
  const projection: Paths = new Map();
  for (let logical = 0; logical < 2; logical++) {
    let energy = 0;
    for (const [k, a] of s[logical]!) {
      energy += a.re * a.re + a.im * a.im;
      if ((k & 1) === logical) accumulate(projection, k >> 1, a.re, a.im);
    }
    if (energy !== norm) throw new Error('Independent conventional logical-branch norm invariant');
  }
  let energy = 0;
  for (const a of projection.values()) energy += a.re * a.re + a.im * a.im;
  return boundedComplexRational(b).f(BigInt(energy), BigInt(4 * norm));
}
/** Independently replay complete literal or simplified source-level
 * conventional MF gate fault population, using separate logical branches
 * and a reconstructed logical input/output Choi projection. */
export function verifyShorConventionalCoherentFaultAudit(
  input: ShorConventionalCoherentFaultAuditRequest,
  claimed: ShorConventionalCoherentFaultAuditReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    b = r.maxIntegerBits;
  if (
    typeof r.cancelAdjacentOuterHadamards !== 'boolean' ||
    !Number.isSafeInteger(r.maxFaultPatterns) ||
    r.maxFaultPatterns < 1 ||
    r.maxFaultPatterns > 1455 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096
  )
    throw new RangeError('Invalid conventional Shor fault replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    program = fixedCircuit(r.cancelAdjacentOuterHadamards),
    counts = { cx: 0, ccx: 0, h: 0, x: 0, 'prepare-zero': 0 };
  for (const g of program.recovery) counts[g.kind]++;
  const expected =
      counts.cx * 15 + counts.ccx * 63 + 3 * (counts.h + counts.x + counts['prepare-zero']),
    norm = 2 ** (3 + counts.h);
  if (
    expected > r.maxFaultPatterns ||
    c.recoveryFaultRows.length !== program.recovery.length ||
    c.logicalRows.length !== 28 ||
    JSON.stringify(c.counts) !== JSON.stringify(counts)
  )
    return mismatch('complete reconstructed source population differs');
  const start: Branches = [new Map([[0, { re: 1, im: 0 }]]), new Map([[1, { re: 1, im: 0 }]])],
    encoded = program.encoder.reduce(stepBoth, start);
  try {
    const external = [
      { qubit: null, pauli: 'I' as const },
      ...Array.from({ length: 9 }, (_, q) =>
        (['X', 'Y', 'Z'] as const).map((pauli) => ({ qubit: q, pauli })),
      ).flat(),
    ];
    for (const [i, e] of external.entries()) {
      const out = program.recovery.reduce(
          stepBoth,
          e.qubit === null ? encoded : injectBoth(encoded, e.qubit, e.pauli),
        ),
        f = entanglementFidelity(out, norm, b);
      if (
        f.n !== f.d ||
        JSON.stringify(c.logicalRows[i]) !==
          JSON.stringify({ ...e, entanglementFidelity: serializeSignedRational(f) })
      )
        return mismatch('pre-existing Pauli logical channel differs');
    }
    let state = encoded,
      patterns = 0,
      failures = 0,
      coefficient = A.f(0n);
    for (const [i, g] of program.recovery.entries()) {
      state = stepBoth(state, g);
      const row = c.recoveryFaultRows[i]!,
        qubits =
          g.kind === 'cx'
            ? [g.control, g.target]
            : g.kind === 'ccx'
              ? [...g.controls, g.target]
              : [g.qubit],
        n = 4 ** qubits.length - 1;
      if (
        row.operationIndex !== i ||
        JSON.stringify(row.gate) !== JSON.stringify(g) ||
        row.patterns.length !== n
      )
        return mismatch('source operation or fault population differs');
      let loc = A.f(0n),
        bad = 0;
      for (let k = 1; k <= n; k++) {
        let z = k,
          s = state;
        const fault = [];
        for (const q of qubits) {
          const pauli = P[z % 4]!;
          z = Math.floor(z / 4);
          fault.push({ qubit: q, pauli });
          s = injectBoth(s, q, pauli);
        }
        const f = entanglementFidelity(program.recovery.slice(i + 1).reduce(stepBoth, s), norm, b),
          loss = A.sub(A.f(1n), f);
        if (loss.n > 0n) bad++;
        loc = A.add(loc, loss);
        if (
          JSON.stringify(row.patterns[k - 1]) !==
          JSON.stringify({ fault, entanglementFidelity: serializeSignedRational(f) })
        )
          return mismatch('independent single-fault Choi fidelity differs');
      }
      const mean = A.scale(loc, 1n, BigInt(n));
      coefficient = A.add(coefficient, mean);
      patterns += n;
      failures += bad;
      if (
        row.rawLogicalFailures !== bad ||
        JSON.stringify(row.meanSingleFaultInfidelity) !==
          JSON.stringify(serializeSignedRational(mean))
      )
        return mismatch('location aggregate differs');
    }
    const exact = serializeSignedRational(coefficient);
    if (
      JSON.stringify([
        c.preexistingErrorPatterns,
        c.totalFaultPatterns,
        c.rawLogicalFailureCount,
        c.firstOrderUniformLocationFaultCoefficient,
        c.reproducesPublishedFaultPopulation,
        c.internalSingleFaultSensitivityDetected,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([28, patterns, failures, exact, patterns === 1416, coefficient.n > 0n, false])
    )
      return mismatch('source-level fault aggregate or provenance differs');
    return {
      status: 'verified-conventional-Shor-source-fault-audit' as const,
      certificate: {
        totalFaultPatterns: patterns,
        rawLogicalFailureCount: failures,
        firstOrderUniformLocationFaultCoefficient: exact,
        reproducesPublishedFaultPopulation: patterns === 1416,
        internalSingleFaultSensitivityDetected: coefficient.n > 0n,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'conventional-Shor-fault-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
