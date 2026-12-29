import { createHash } from 'node:crypto';
/** Replayable sparse-input shifted QFT construction and conservative
 * omitted-phase bound, arXiv:2511.15674v2 Fig.9. The output uses reversed
 * bit significance explicitly instead of claiming swaps are free. */
export interface FourierTurn {
  readonly numerator: number;
  readonly denominator: number;
}
export interface FourierAxisPlan {
  readonly gridQubits: number;
  readonly modeQubits: number;
  readonly waveNumberShift: FourierTurn;
  readonly gridShift: FourierTurn;
  readonly maximumPhaseExponent: number;
}
export interface ShiftedFourierInterpolationRequest {
  readonly contextId: string;
  readonly axes: readonly FourierAxisPlan[];
  readonly maximumStateNormError: FourierTurn;
}
type F = { n: bigint; d: bigint };
const abs = (a: bigint) => (a < 0n ? -a : a);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function f(n: bigint, d = 1n): F {
  if (d <= 0n) throw new RangeError('Invalid Fourier turn denominator');
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
const out = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const parse = (r: FourierTurn) => {
  const raw: unknown = r;
  if (
    raw === null ||
    typeof raw !== 'object' ||
    !Number.isSafeInteger(r.numerator) ||
    !Number.isSafeInteger(r.denominator)
  )
    throw new RangeError('Invalid rational Fourier turn');
  return f(BigInt(r.numerator), BigInt(r.denominator));
};
type Gate =
  | { readonly kind: 'h'; readonly qubit: number }
  | { readonly kind: 'p'; readonly qubit: number; readonly turns: ReturnType<typeof out> }
  | {
      readonly kind: 'cp';
      readonly control: number;
      readonly target: number;
      readonly turns: ReturnType<typeof out>;
    };
export function planShiftedFourierInterpolation(r: ShiftedFourierInterpolationRequest) {
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !Array.isArray(r.axes) ||
    r.axes.length < 1 ||
    r.axes.length > 32
  )
    throw new RangeError('Invalid shifted Fourier axes');
  const error = parse(r.maximumStateNormError);
  if (error.n < 0n || error.n > 2n * error.d)
    throw new RangeError('Invalid state-norm error budget');
  let qubitOffset = 0,
    global = f(0n),
    omission = f(0n),
    totalIdeal = 0,
    totalRetained = 0,
    totalH = 0,
    totalP = 0;
  const axes = Array.from(r.axes, (a: FourierAxisPlan) => {
    const raw: unknown = a;
    if (raw === null || typeof raw !== 'object') throw new RangeError('Malformed Fourier axis');
    const { gridQubits: n, modeQubits: k, maximumPhaseExponent: cut } = a;
    if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > 64 ||
      !Number.isSafeInteger(k) ||
      k < 0 ||
      k > n ||
      !Number.isSafeInteger(cut) ||
      cut < 1 ||
      cut > n
    )
      throw new RangeError('Invalid Fourier bit budget');
    const A = parse(a.waveNumberShift),
      B = parse(a.gridShift),
      N = 1n << BigInt(n);
    const gates: Gate[] = [];
    const phase = (q: number, v: F) => {
      const t = f(((v.n % v.d) + v.d) % v.d, v.d);
      if (t.n !== 0n) {
        gates.push({ kind: 'p', qubit: q + qubitOffset, turns: out(t) });
        totalP++;
      }
    };
    // Input coordinate k=sum 2^q k_q. High, unoccupied bits are proved zero.
    for (let q = 0; q < k; q++) phase(q, mul(B, f(1n << BigInt(q), N)));
    let ideal = 0,
      retained = 0,
      omitted = f(0n);
    // H on j from high to low, with still-classical lower input bits q<j.
    for (let j = n - 1; j >= 0; j--) {
      gates.push({ kind: 'h', qubit: qubitOffset + j });
      totalH++;
      for (let q = 0; q < Math.min(j, k); q++) {
        const e = j - q + 1,
          t = f(1n, 1n << BigInt(e));
        ideal++;
        if (e <= cut) {
          gates.push({
            kind: 'cp',
            control: qubitOffset + q,
            target: qubitOffset + j,
            turns: out(t),
          });
          retained++;
        } else omitted = add(omitted, t);
      }
    }
    // Output l=sum 2^(n-1-j) l_j after this no-swap QFT.
    for (let j = 0; j < n; j++) phase(j, mul(A, f(1n, 1n << BigInt(j + 1))));
    const offset = qubitOffset;
    qubitOffset += n;
    totalIdeal += ideal;
    totalRetained += retained;
    omission = add(omission, omitted);
    global = add(global, mul(mul(A, B), f(1n, N)));
    return {
      offset,
      gridQubits: n,
      modeQubits: k,
      maximumPhaseExponent: cut,
      inputKnownZeroQubits: Array.from({ length: n - k }, (_, i) => offset + k + i),
      outputBitsMostSignificantFirst: Array.from({ length: n }, (_, i) => offset + i),
      idealControlledPhases: ideal,
      retainedControlledPhases: retained,
      omittedTurns: out(omitted),
      gates,
      waveNumberShift: out(A),
      gridShift: out(B),
    };
  });
  // pi < 355/113, so sum of omitted operator differences <= 2*pi*sum(turns).
  const upper = mul(omission, f(710n, 113n)),
    bound = upper.n > 2n * upper.d ? f(2n) : upper;
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          axes: axes.map(
            ({ gridQubits, modeQubits, maximumPhaseExponent, waveNumberShift, gridShift }) => ({
              gridQubits,
              modeQubits,
              maximumPhaseExponent,
              waveNumberShift,
              gridShift,
            }),
          ),
          error: out(error),
        }),
      )
      .digest('hex'),
    totalQubits: qubitOffset,
    globalPhaseTurns: out(f(((global.n % global.d) + global.d) % global.d, global.d)),
    idealControlledPhases: totalIdeal,
    retainedControlledPhases: totalRetained,
    omittedControlledPhases: totalIdeal - totalRetained,
    hadamards: totalH,
    singleQubitPhases: totalP,
    stateNormErrorUpperBound: out(bound),
    meetsErrorBudget: bound.n * error.d <= error.n * bound.d,
    axes,
    scope: 'declared-zero-padded-input-subspace-no-swap-output' as const,
  };
}
