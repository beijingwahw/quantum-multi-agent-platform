import { createHash } from 'node:crypto';
import type {
  PrimePrescribedCommutationLinSatRequest,
  solvePrimePrescribedCommutationLinSat,
} from './prime-prescribed-commutation-linsat.js';
type Result = ReturnType<typeof solvePrimePrescribedCommutationLinSat>;
type Label = { x: number[]; z: number[]; phase: number };
type Linear =
  | { kind: 'satisfiable'; solution: number[] }
  | { kind: 'inconsistent'; witness: number[]; nonzeroRhs: number };
/** Independent rank and exact label replay. Each equation is evaluated by
 * repeated multiplication rather than the producer's closed power formula.
 * Inconsistent phase/classical systems carry an explicit dual row witness. */
export function verifyPrimePrescribedCommutationLinSat(
  input: PrimePrescribedCommutationLinSatRequest,
  q: Result,
) {
  const r = structuredClone(input),
    p = r.prime,
    n = r.commutation.length,
    m = r.equations.length,
    c = q.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
    if (
      !Object.is(
        q.scope,
        'finite-prime-alternating-commutation-operator-linear-satisfiability-minimal-Pauli-realization',
      ) ||
      !valid(p, 2, 97) ||
      !valid(n, 1, 128) ||
      !valid(m, 1, 128) ||
      !valid(r.maximumAlgebraWork, 1, 100000000) ||
      r.commutation.some((row) => row.length !== n || row.some((x) => !valid(x, 0, p - 1))) ||
      r.equations.some(
        (e) =>
          e.coefficients.length !== n ||
          e.coefficients.some((x) => !valid(x, 0, p - 1)) ||
          !valid(e.target, 0, p - 1),
      )
    )
      return fail('scope or dimensions');
    for (let a = 2; a * a <= p; a++) if (p % a === 0) return fail('nonprime modulus');
    const f = (x: number) => ((x % p) + p) % p,
      h = (x: number) => ((x % (2 * p)) + 2 * p) % (2 * p);
    const dot = (a: readonly number[], b: readonly number[]) =>
      f(a.reduce((s, x, i) => s + x * b[i]!, 0));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (
          (i === j && r.commutation[i]![j] !== 0) ||
          f(r.commutation[i]![j]! + r.commutation[j]![i]!) !== 0
        )
          return fail('nonalternating matrix');
    const work = 8 * n * n * n + 8 * m * n * n + 8 * m * m * (n + m) + 8 * m * n + 8 * p * n * n;
    if (work > r.maximumAlgebraWork) return fail('producer work budget');
    let incompatible = false;
    for (const e of r.equations)
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
          if (e.coefficients[i] !== 0 && e.coefficients[j] !== 0 && r.commutation[i]![j] !== 0)
            incompatible = true;
    const shape = c as {
      variables?: number[];
      variable?: number;
      equation?: number;
      commutator?: number;
    };
    if (shape.variables !== undefined) {
      const [i, j] = shape.variables;
      if (
        !Object.is(q.status, 'prime-linsat-local-compatibility-withheld') ||
        typeof shape.equation !== 'number' ||
        !valid(shape.equation, 0, m - 1) ||
        i === undefined ||
        j === undefined ||
        !valid(i, 0, n - 1) ||
        !valid(j, 0, n - 1) ||
        i === j ||
        r.equations[shape.equation]!.coefficients[i] === 0 ||
        r.equations[shape.equation]!.coefficients[j] === 0 ||
        shape.commutator === 0 ||
        shape.commutator !== r.commutation[i]![j]
      )
        return fail('local invalidity witness');
      return {
        status: 'verified-prime-linsat-local-compatibility-withheld' as const,
        certificate: { equation: shape.equation },
      };
    }
    if (incompatible) return fail('local compatibility not established');
    if (shape.variable !== undefined) {
      if (
        !Object.is(q.status, 'prime-linsat-noncentral-equation-unsatisfiable') ||
        typeof shape.equation !== 'number' ||
        !valid(shape.equation, 0, m - 1) ||
        !valid(shape.variable, 0, n - 1) ||
        shape.commutator === 0 ||
        shape.commutator !==
          dot(r.commutation[shape.variable]!, r.equations[shape.equation]!.coefficients)
      )
        return fail('noncentral witness');
      return {
        status: 'verified-prime-linsat-noncentral-equation-unsatisfiable' as const,
        certificate: { equation: shape.equation },
      };
    }
    if (!('artifactDigest' in c)) return fail('unknown certificate');
    if (r.equations.some((e) => r.commutation.some((row) => dot(row, e.coefficients) !== 0)))
      return fail('base centrality');
    const inv = (x: number) => {
      let a = 1,
        b = p - 2;
      while (b) {
        if (b & 1) a = f(a * x);
        x = f(x * x);
        b >>= 1;
      }
      return a;
    };
    const mat = r.commutation.map((row) => [...row]);
    let rank = 0;
    for (let j = 0; j < n; j++) {
      const i = mat.findIndex((a, k) => k >= rank && a[j] !== 0);
      if (i < 0) continue;
      [mat[i], mat[rank]] = [mat[rank]!, mat[i]!];
      const a = mat[rank]!,
        z = inv(a[j]!);
      for (let k = rank + 1; k < n; k++) {
        const b = mat[k]!,
          v = f(b[j]! * z);
        for (let s = j; s < n; s++) b[s] = f(b[s]! - v * a[s]!);
      }
      rank++;
    }
    const k = c.minimalPauliQudits;
    if (
      !valid(k, 0, n) ||
      2 * k !== rank ||
      c.hilbertDimension !== String(BigInt(p) ** BigInt(k)) ||
      c.algebraWorkUpperEstimate !== work ||
      !Object.is(c.physicalContextualityExperimentExecuted, false)
    )
      return fail('minimal rank or scope mismatch');
    if (p * n * m * Math.max(1, k) > Math.min(100000000, r.maximumAlgebraWork * 16))
      return {
        status: 'prime-linsat-independent-replay-work-withheld' as const,
        certificate: null,
      };
    // Independent word multiplication in canonical X^x Z^z convention.
    const multiply = (a: Label, b: Label): Label => ({
      x: a.x.map((v, i) => f(v + b.x[i]!)),
      z: a.z.map((v, i) => f(v + b.z[i]!)),
      phase: h(a.phase + b.phase + 2 * a.z.reduce((s, v, i) => s + v * b.x[i]!, 0)),
    });
    const identity = () => ({ x: Array<number>(k).fill(0), z: Array<number>(k).fill(0), phase: 0 });
    const evalWord = (ls: Label[], exponents: readonly number[]) => {
      let o = identity();
      for (let i = 0; i < ls.length; i++)
        for (let z = 0; z < exponents[i]!; z++) o = multiply(o, ls[i]!);
      return o;
    };
    const scalar = (x: Label) => x.x.every((v) => v === 0) && x.z.every((v) => v === 0);
    const validate = (ls: Label[]) => {
      if (
        ls.length !== n ||
        ls.some(
          (x) =>
            x.x.length !== k ||
            x.z.length !== k ||
            x.x.some((v) => !valid(v, 0, p - 1)) ||
            x.z.some((v) => !valid(v, 0, p - 1)) ||
            !valid(x.phase, 0, 2 * p - 1),
        )
      )
        return false;
      for (let i = 0; i < n; i++) {
        const a = ls[i]!;
        let z = identity();
        for (let j = 0; j < p; j++) z = multiply(z, a);
        if (!scalar(z) || z.phase !== 0) return false;
        for (let j = 0; j < n; j++) {
          const b = ls[j]!;
          if (f(dot(a.z, b.x) - dot(b.z, a.x)) !== r.commutation[i]![j]) return false;
        }
      }
      return true;
    };
    if (!validate(c.base)) return fail('base Pauli label or power defect');
    const phases = r.equations.map((e) => {
      const a = evalWord(c.base, e.coefficients);
      if (!scalar(a) || a.phase % 2 !== 0) throw new Error('non-scalar or nonroot equation');
      return a.phase / 2;
    });
    if (
      phases.length !== c.initialEquationPhases.length ||
      phases.some((x, i) => x !== c.initialEquationPhases[i])
    )
      return fail('base equation phase defect');
    const certifyLinear = (proof: Linear, rhs: readonly number[]) => {
      if (proof.kind === 'satisfiable')
        return (
          proof.solution.length === n &&
          proof.solution.every((x) => valid(x, 0, p - 1)) &&
          r.equations.every((e, i) => dot(e.coefficients, proof.solution) === rhs[i])
        );
      if (
        proof.witness.length !== m ||
        proof.witness.some((x) => !valid(x, 0, p - 1)) ||
        !valid(proof.nonzeroRhs, 1, p - 1) ||
        dot(proof.witness, rhs) !== proof.nonzeroRhs
      )
        return false;
      for (let j = 0; j < n; j++)
        if (
          dot(
            proof.witness,
            r.equations.map((e) => e.coefficients[j]!),
          ) !== 0
        )
          return false;
      return true;
    };
    if (
      !certifyLinear(
        c.classical,
        r.equations.map((e) => e.target),
      ) ||
      !certifyLinear(
        c.correction,
        r.equations.map((e, i) => f(e.target - phases[i]!)),
      )
    )
      return fail('linear proof mismatch');
    if (c.correction.kind === 'satisfiable') {
      if (
        !c.assignment ||
        !validate(c.assignment) ||
        !Object.is(q.status, 'certified-prime-linsat-operator-satisfiable')
      )
        return fail('assignment withheld');
      for (const e of r.equations) {
        const z = evalWord(c.assignment, e.coefficients);
        if (!scalar(z) || z.phase !== 2 * e.target) return fail('assigned equation defect');
      }
    } else if (
      c.assignment !== null ||
      !Object.is(q.status, 'certified-prime-linsat-phase-inconsistent')
    )
      return fail('nonempty contradictory assignment');
    if (
      c.operatorSatisfiable !== (c.assignment !== null) ||
      c.classicalSatisfiable !== (c.classical.kind === 'satisfiable') ||
      c.contextualGap !== (c.operatorSatisfiable && !c.classicalSatisfiable)
    )
      return fail('satisfiability summary mismatch');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-prime-prescribed-commutation-linsat' as const,
      certificate: {
        artifactDigest,
        verifiedRank: rank,
        operatorSatisfiable: c.operatorSatisfiable,
        classicalSatisfiable: c.classicalSatisfiable,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid linear witness');
  }
}
