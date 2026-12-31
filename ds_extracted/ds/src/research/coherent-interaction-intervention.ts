import { createHash } from 'node:crypto';
/** Matched exact circuit intervention, arXiv:2603.16321v2 Sec III.3.
 * Coherent CNOT, dephased-control CNOT, and bypass are distinct channels.
 * Small ideal density reference, not a classical learner comparison. */
export type InteractionGate =
  | { readonly kind: 'h' | 's' | 'x' | 'z'; readonly qubit: number }
  | { readonly kind: 'cnot'; readonly control: number; readonly target: number };
export interface CoherentInteractionRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly initialRealNumerators: readonly number[];
  readonly initialImagNumerators: readonly number[];
  readonly gates: readonly InteractionGate[];
  readonly readoutQubit: number;
  readonly label: 0 | 1;
  readonly maxIntegerBits: number;
}
type C = readonly [bigint, bigint];
const zero: C = [0n, 0n];
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
const neg = (a: C): C => [-a[0], -a[1]];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const conj = (a: C): C => [a[0], -a[1]];
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function f(n: bigint, d: bigint) {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
const isArray = (x: unknown): boolean => Array.isArray(x);
export function evaluateCoherentInteractionIntervention(r: CoherentInteractionRequest) {
  const {
    contextId,
    qubits: n,
    initialRealNumerators: R,
    initialImagNumerators: J,
    gates,
    readoutQubit,
    label,
    maxIntegerBits: bits,
  } = r;
  const rawLabel: unknown = label;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 6 ||
    !isArray(R) ||
    !isArray(J) ||
    !isArray(gates) ||
    gates.length > 256 ||
    !Number.isSafeInteger(bits) ||
    bits < 16 ||
    bits > 65536 ||
    (rawLabel !== 0 && rawLabel !== 1)
  )
    throw new RangeError('Invalid bounded coherent-interaction experiment');
  const N = 2 ** n,
    q = (i: number) => Number.isSafeInteger(i) && i >= 0 && i < n;
  if (
    R.length !== N ||
    J.length !== N ||
    !Array.from(R).every(Number.isSafeInteger) ||
    !Array.from(J).every(Number.isSafeInteger) ||
    !q(readoutQubit)
  )
    throw new RangeError('Invalid intervention state dimension or readout');
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > bits)
      throw new RangeError('Intervention integer budget exceeded');
    return x;
  };
  const psi = Array.from(R, (x, i) => [BigInt(x), BigInt(J[i]!)] as C);
  const norm = check(psi.reduce((s, v) => s + v[0] * v[0] + v[1] * v[1], 0n));
  if (norm === 0n) throw new RangeError('Zero intervention input state');
  const plan = Array.from(gates, (g) => {
    const raw: unknown = g,
      kind: unknown = g.kind;
    if (raw === null || typeof raw !== 'object')
      throw new RangeError('Malformed intervention gate');
    if (g.kind === 'cnot') {
      if (!q(g.control) || !q(g.target) || g.control === g.target)
        throw new RangeError('Invalid intervention CNOT');
      return { kind: g.kind, control: g.control, target: g.target };
    }
    if ((kind !== 'h' && kind !== 's' && kind !== 'x' && kind !== 'z') || !q(g.qubit))
      throw new RangeError('Invalid intervention gate');
    return { kind: g.kind, qubit: g.qubit };
  });
  const run = (mode: 'coherent' | 'incoherent-control' | 'bypass') => {
    let density = psi.map((a) => psi.map((b) => mul(a, conj(b)))),
      den = norm;
    for (const g of plan) {
      if (g.kind === 'cnot') {
        if (mode === 'bypass') continue;
        const control = 1 << g.control,
          target = 1 << g.target,
          perm = (j: number) => (j & control ? j ^ target : j);
        density = Array.from({ length: N }, (_, i) =>
          Array.from({ length: N }, (_, j) =>
            mode === 'incoherent-control' && ((i ^ j) & control) !== 0
              ? zero
              : density[perm(i)]![perm(j)]!,
          ),
        );
      } else {
        const flag = 1 << g.qubit;
        if (g.kind === 'x')
          density = Array.from({ length: N }, (_, i) =>
            Array.from({ length: N }, (_, j) => density[i ^ flag]![j ^ flag]!),
          );
        else if (g.kind === 'z')
          density = density.map((row, i) =>
            row.map((v, j) => (((i ^ j) & flag) !== 0 ? neg(v) : v)),
          );
        else if (g.kind === 's') {
          const phase = (i: number): C => ((i & flag) !== 0 ? [0n, 1n] : [1n, 0n]);
          density = density.map((row, i) =>
            row.map((v, j) => mul(mul(phase(i), v), conj(phase(j)))),
          );
        } else {
          // H rho H: numerator factors have ±1 signs and common denominator 2.
          const old = density;
          const transformed = Array.from({ length: N }, (_, i) =>
            Array.from({ length: N }, (_, j) =>
              add(old[i & ~flag]![j]!, i & flag ? neg(old[i | flag]![j]!) : old[i | flag]![j]!),
            ),
          );
          density = Array.from({ length: N }, (_, i) =>
            Array.from({ length: N }, (_, j) =>
              add(
                transformed[i]![j & ~flag]!,
                j & flag ? neg(transformed[i]![j | flag]!) : transformed[i]![j | flag]!,
              ),
            ),
          );
          den = check(den * 2n);
        }
      }
      for (const row of density)
        for (const v of row) {
          check(v[0]);
          check(v[1]);
        }
    }
    let total = 0n,
      correct = 0n;
    for (let i = 0; i < N; i++) {
      const v = density[i]![i]!;
      if (v[0] < 0n || v[1] !== 0n)
        throw new Error('Intervention density diagonal invariant failed');
      total += v[0];
      if (((i >> readoutQubit) & 1) === label) correct += v[0];
    }
    if (total !== den) throw new Error('Intervention trace conservation failed');
    return { mode, correct, den, report: { mode, correctLabelProbability: f(correct, den) } };
  };
  const a = run('coherent'),
    b = run('incoherent-control'),
    c = run('bypass');
  const diff = (x: typeof a, y: typeof a) =>
    f(x.correct * y.den - y.correct * x.den, x.den * y.den);
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, n, R, J, plan, readoutQubit, label }))
      .digest('hex'),
    coherent: a.report,
    incoherentControl: b.report,
    bypass: c.report,
    coherenceSpecificContrast: diff(a, b),
    classicalInteractionContrast: diff(b, c),
    coherentVsBypass: diff(a, c),
    matchedOneQubitGateCount: plan.filter((x) => x.kind !== 'cnot').length,
    declaredTwoQubitGateCount: plan.filter((x) => x.kind === 'cnot').length,
    scope: 'finite-untrained-declared-circuit-intervention' as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}
