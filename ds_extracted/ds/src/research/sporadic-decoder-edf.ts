/** Exact uniprocessor processor-demand test for *preemptible* sporadic
 * software decoder jobs, independent constrained deadlines, no blocking or
 * overhead. Not applicable to nonpreemptive FPGA service without a separate
 * proof. Model-specific reference inspired by scarce classical decoding. */
export interface SporadicDecoderEdfRequest {
  readonly contexts: ReadonlyArray<{
    readonly id: string;
    readonly minimumInterarrivalTicks: number;
    readonly serviceTicks: number;
    readonly relativeDeadlineTicks: number;
  }>;
  readonly maxHorizonTicks: number;
  readonly maxCriticalEvents: number;
  readonly maxWork: number;
}
function gcd(x: bigint, y: bigint) {
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}
type Fraction = { n: bigint; d: bigint };
function fraction(n: bigint, d: bigint): Fraction {
  const g = gcd(n < 0n ? -n : n, d);
  return { n: n / g, d: d / g };
}
function add(x: Fraction, y: Fraction) {
  return fraction(x.n * y.d + y.n * x.d, x.d * y.d);
}
const show = (x: Fraction) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
/** dbf(t)=Σ max(0,1+floor((t-D_i)/T_i)) C_i. For U<1,
 * dbf(t)≤Ut+B with B=ΣC_i(1-D_i/T_i), so only t<B/(1-U) can
 * violate. For U=1, constrained deadlines imply dbf(t+H)=dbf(t)+H.
 * All demand increments occur at declared absolute deadline points. */
export function certifySporadicDecoderEdf(r: SporadicDecoderEdfRequest) {
  const positive = (x: number) => Number.isSafeInteger(x) && x > 0;
  if (
    r.contexts.length < 1 ||
    r.contexts.length > 64 ||
    !positive(r.maxHorizonTicks) ||
    r.maxHorizonTicks > 10_000_000 ||
    !positive(r.maxCriticalEvents) ||
    r.maxCriticalEvents > 1_000_000 ||
    !positive(r.maxWork) ||
    r.maxWork > 10_000_000
  )
    throw new RangeError('Invalid sporadic decoder certification bounds');
  const seen = new Set<string>();
  let utilization = fraction(0n, 1n),
    burst = fraction(0n, 1n),
    hyperperiod = 1n;
  const rows = r.contexts.map((c) => {
    if (
      !c.id ||
      seen.has(c.id) ||
      ![c.minimumInterarrivalTicks, c.serviceTicks, c.relativeDeadlineTicks].every(positive) ||
      c.relativeDeadlineTicks > c.minimumInterarrivalTicks
    )
      throw new RangeError('Invalid constrained-deadline decoder context');
    seen.add(c.id);
    const t = BigInt(c.minimumInterarrivalTicks),
      d = BigInt(c.relativeDeadlineTicks),
      s = BigInt(c.serviceTicks);
    utilization = add(utilization, fraction(s, t));
    burst = add(burst, fraction(s * (t - d), t));
    hyperperiod = (hyperperiod / gcd(hyperperiod, t)) * t;
    return { id: c.id, t, d, s };
  });
  const common = {
    utilization: show(utilization),
    burstBound: show(burst),
    scope: 'preemptible-single-processor-sporadic-constrained-deadlines-no-overhead' as const,
  };
  if (utilization.n > utilization.d)
    return {
      ...common,
      status: 'infeasible-utilization' as const,
      checkedCriticalEvents: 0,
      horizonTicks: null,
      witness: null,
    };
  // U<1: integer t≥ceil(B/(1−U)) is automatically safe. Include
  // the boundary itself for deterministic conservative census if affordable.
  const horizon =
    utilization.n === utilization.d
      ? hyperperiod
      : (burst.n * utilization.d + burst.d * (utilization.d - utilization.n) - 1n) /
        (burst.d * (utilization.d - utilization.n));
  // Implicit deadlines give B=0; the utilization condition alone suffices,
  // including equality, without needing a possibly huge hyperperiod.
  const effectiveHorizon = burst.n === 0n ? 0n : horizon;
  const count = rows.reduce(
    (a, c) => a + (effectiveHorizon < c.d ? 0n : 1n + (effectiveHorizon - c.d) / c.t),
    0n,
  );
  const work = count * BigInt(rows.length + 1);
  if (
    effectiveHorizon > BigInt(r.maxHorizonTicks) ||
    count > BigInt(r.maxCriticalEvents) ||
    work > BigInt(r.maxWork)
  )
    return {
      ...common,
      status: 'budget-exhausted' as const,
      checkedCriticalEvents: 0,
      horizonTicks: effectiveHorizon.toString(),
      requiredCriticalEvents: count.toString(),
      requiredWork: work.toString(),
      witness: null,
    };
  const points = new Set<bigint>();
  for (const c of rows) for (let t = c.d; t <= effectiveHorizon; t += c.t) points.add(t);
  let checked = 0;
  for (const at of [...points].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))) {
    checked++;
    const contributions = rows.map((c) => ({
      id: c.id,
      demand: at < c.d ? 0n : (1n + (at - c.d) / c.t) * c.s,
    }));
    const demand = contributions.reduce((a, c) => a + c.demand, 0n);
    if (demand > at)
      return {
        ...common,
        status: 'infeasible-demand' as const,
        checkedCriticalEvents: checked,
        horizonTicks: effectiveHorizon.toString(),
        requiredCriticalEvents: count.toString(),
        requiredWork: work.toString(),
        witness: {
          intervalTicks: at.toString(),
          demandTicks: demand.toString(),
          contributions: contributions.map((c) => ({ id: c.id, demandTicks: c.demand.toString() })),
        },
      };
  }
  return {
    ...common,
    status: 'certified-all-sporadic-arrivals' as const,
    checkedCriticalEvents: checked,
    horizonTicks: effectiveHorizon.toString(),
    requiredCriticalEvents: count.toString(),
    requiredWork: work.toString(),
    witness: null,
  };
}
