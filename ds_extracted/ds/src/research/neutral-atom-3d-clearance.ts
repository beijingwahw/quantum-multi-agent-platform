import { createHash } from 'node:crypto';
/** Continuous geometry certificate for declared synchronized piecewise-linear
 * 3D atom trajectories. Inspired by 3D neutral-atom reconfiguration (arXiv
 * 2612.17313v2), not an optical-trap or coherence simulator. */
export interface NeutralAtom3dClearanceRequest {
  readonly contextId: string;
  readonly coordinateUnit: string;
  readonly tickUnit: string;
  readonly minimumSeparation: number;
  readonly maximumSpeedUnitsPerTick: number;
  readonly maxWork: number;
  readonly ticks: readonly number[];
  readonly atoms: ReadonlyArray<{
    readonly id: string;
    readonly positions: ReadonlyArray<readonly [number, number, number]>;
  }>;
}
type Vec = readonly [bigint, bigint, bigint];
const isArray = (x: unknown): boolean => Array.isArray(x);
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}
function rational(a: bigint, b: bigint) {
  const g = gcd(a, b);
  return { numerator: (a / g).toString(), denominator: (b / g).toString() };
}
export function verifyNeutralAtom3dClearance(input: NeutralAtom3dClearanceRequest) {
  const r = structuredClone(input);
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    typeof r.coordinateUnit !== 'string' ||
    !r.coordinateUnit.trim() ||
    typeof r.tickUnit !== 'string' ||
    !r.tickUnit.trim() ||
    !nonneg(r.minimumSeparation) ||
    r.minimumSeparation === 0 ||
    !nonneg(r.maximumSpeedUnitsPerTick) ||
    !nonneg(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 20000000 ||
    !isArray(r.ticks) ||
    r.ticks.length < 2 ||
    r.ticks.length > 4096 ||
    !isArray(r.atoms) ||
    r.atoms.length < 1 ||
    r.atoms.length > 4096 ||
    r.ticks.some((x, i) => !nonneg(x) || (i > 0 && x <= r.ticks[i - 1]!))
  )
    throw new RangeError('Invalid bounded synchronized 3D transport model');
  const n = r.atoms.length,
    frames = r.ticks.length - 1;
  const work = BigInt(frames) * ((BigInt(n) * BigInt(n - 1)) / 2n + BigInt(n));
  if (work > BigInt(r.maxWork)) throw new RangeError('3D trajectory work budget exceeded');
  const ids = new Set<string>();
  const atoms = r.atoms.map((a) => {
    const raw: unknown = a;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof a.id !== 'string' ||
      !a.id.trim() ||
      ids.has(a.id) ||
      !isArray(a.positions) ||
      a.positions.length !== r.ticks.length
    )
      throw new RangeError('Invalid 3D trajectory identity');
    ids.add(a.id);
    return {
      id: a.id,
      positions: a.positions.map((p): Vec => {
        const rawPosition: unknown = p;
        if (
          !Array.isArray(rawPosition) ||
          rawPosition.length !== 3 ||
          !p.every(Number.isSafeInteger)
        )
          throw new RangeError('Invalid 3D position');
        return [BigInt(p[0]), BigInt(p[1]), BigInt(p[2])];
      }),
    };
  });
  const clearance = BigInt(r.minimumSeparation) ** 2n,
    speed = BigInt(r.maximumSpeedUnitsPerTick) ** 2n;
  let worst: {
    a: string;
    b: string;
    frame: number;
    num: bigint;
    den: bigint;
    timeNum: bigint;
    timeDen: bigint;
  } | null = null;
  let collisionIntervals = 0,
    speedViolations = 0;
  for (let frame = 0; frame < frames; frame++) {
    const t = BigInt(r.ticks[frame]!),
      dt = BigInt(r.ticks[frame + 1]!) - t;
    const movement = atoms.map((a) => sub(a.positions[frame + 1]!, a.positions[frame]!));
    for (const v of movement) if (dot(v, v) > speed * dt * dt) speedViolations++;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const p = sub(atoms[i]!.positions[frame]!, atoms[j]!.positions[frame]!),
          v = sub(movement[i]!, movement[j]!),
          pp = dot(p, p),
          vv = dot(v, v),
          pv = dot(p, v);
        let a = 0n,
          b = 1n,
          num = pp,
          den = 1n;
        if (vv !== 0n && pv < 0n) {
          if (-pv >= vv) {
            a = 1n;
            num = pp + 2n * pv + vv;
          } else {
            a = -pv;
            b = vv;
            num = pp * vv - pv * pv;
            den = vv;
          }
        }
        if (num < 0n) throw new Error('Negative exact squared distance');
        if (num < clearance * den) collisionIntervals++;
        if (worst === null || num * worst.den < worst.num * den)
          worst = {
            a: atoms[i]!.id,
            b: atoms[j]!.id,
            frame,
            num,
            den,
            timeNum: t * b + a * dt,
            timeDen: b,
          };
      }
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    collisionIntervals,
    speedViolations,
    geometryAdmitted: collisionIntervals === 0 && speedViolations === 0,
    minimumSquaredSeparation: worst === null ? null : rational(worst.num, worst.den),
    closestApproach:
      worst === null
        ? null
        : {
            atomIds: [worst.a, worst.b],
            frame: worst.frame,
            tick: rational(worst.timeNum, worst.timeDen),
          },
    work: work.toString(),
    scope: 'declared-synchronized-piecewise-linear-3d-geometry' as const,
    coherenceOrTrapDynamicsProved: false as const,
  };
}
