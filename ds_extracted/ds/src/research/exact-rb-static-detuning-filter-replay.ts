import { createHash } from 'node:crypto';
import type {
  ExactRbStaticDetuningFilterRequest,
  RbSquareQuarterTurn,
  certifyExactRbStaticDetuningFilter,
} from './exact-rb-static-detuning-filter.js';
export type ExactRbStaticDetuningFilterReport = ReturnType<
  typeof certifyExactRbStaticDetuningFilter
>;
type V = [number, number, number];
type M = [V, V, V];
/** Independently track signed Pauli-axis frames. Cross term comes from
 * all 24² ordered adjacent Clifford pairs directly, not the mean-vector
 * factorization used by the producer. */
export function verifyExactRbStaticDetuningFilter(
  input: ExactRbStaticDetuningFilterRequest,
  claimed: ExactRbStaticDetuningFilterReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const allowed = new Set(['x+', 'x-', 'y+', 'y-', 'vz+', 'vz-']);
    if (
      !Number.isSafeInteger(r.maximumWork) ||
      r.maximumWork < 1 ||
      r.maximumWork > 10000000 ||
      r.cliffords.length !== 24 ||
      r.cliffords.some(
        (x) =>
          typeof x.id !== 'string' ||
          !x.id.trim() ||
          x.pulses.length > 128 ||
          x.pulses.some((p) => !allowed.has(p)),
      ) ||
      new Set(r.cliffords.map((x) => x.id)).size !== 24
    )
      return mismatch('Original RB compilation population invalid');
    const total = r.cliffords.reduce((s, x) => s + x.pulses.length, 0),
      work = total * 24 + 24 * 24 * 9;
    if (work > r.maximumWork) return mismatch('Original RB static replay work withheld');
    const neg = (a: V): V => [-a[0], -a[1], -a[2]],
      sum = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
      dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
      rows = [],
      endpoints = new Set<string>(),
      axes = new Set<RbSquareQuarterTurn>();
    let physical = 0,
      virtual = 0;
    for (const clifford of r.cliffords) {
      let x: V = [1, 0, 0],
        y: V = [0, 1, 0],
        z: V = [0, 0, 1],
        response: V = [0, 0, 0],
        count = 0;
      for (const g of clifford.pulses) {
        switch (g) {
          case 'x+':
            response = sum(response, sum(y, z));
            [y, z] = [neg(z), y];
            break;
          case 'x-':
            response = sum(response, sum(neg(y), z));
            [y, z] = [z, neg(y)];
            break;
          case 'y+':
            response = sum(response, sum(neg(x), z));
            [x, z] = [z, neg(x)];
            break;
          case 'y-':
            response = sum(response, sum(x, z));
            [x, z] = [neg(z), x];
            break;
          case 'vz+':
            [x, y] = [neg(y), x];
            break;
          case 'vz-':
            [x, y] = [y, neg(x)];
            break;
        }
        if (g === 'vz+' || g === 'vz-') virtual++;
        else {
          axes.add(g);
          count++;
          physical++;
        }
      }
      const endpoint: M = [x, y, z],
        key = JSON.stringify(endpoint);
      if (endpoints.has(key)) return mismatch('Original 24 Clifford endpoints are not distinct');
      endpoints.add(key);
      rows.push({ id: clifford.id, endpoint, scaledIntegral: response, physicalPulses: count });
    }
    let individual = 0,
      adjacent = 0;
    for (const x of rows) {
      individual += dot(x.scaledIntegral, x.scaledIntegral);
      for (const y of rows) {
        // Rotate second response by first endpoint as required by the original concatenation.
        const p = x.endpoint,
          v = y.scaledIntegral,
          rot: V = [
            v[0] * p[0][0] + v[1] * p[1][0] + v[2] * p[2][0],
            v[0] * p[0][1] + v[1] * p[1][1] + v[2] * p[2][1],
            v[0] * p[0][2] + v[1] * p[1][2] + v[2] * p[2][2],
          ];
        adjacent += dot(x.scaledIntegral, rot);
      }
    }
    const fraction = (n: bigint, d: bigint) => {
        let x = n < 0n ? -n : n,
          y = d;
        while (y) {
          const m = x % y;
          x = y;
          y = m;
        }
        return { numerator: String(n / x), denominator: String(d / x) };
      },
      combined = 24n * BigInt(individual) + 2n * BigInt(adjacent);
    if (combined < 0n) return mismatch('Original RB exact static filter contradicts positivity');
    const expected = {
        rows,
        requiredWork: work,
        physicalAxes: [...axes].sort(),
        totalVirtualQuarterTurns: virtual,
        meanPhysicalPulses: fraction(BigInt(physical), 24n),
        singleCliffordScaledFilter: fraction(24n * BigInt(individual), 576n),
        adjacentCrossScaledFilter: fraction(2n * BigInt(adjacent), 576n),
        asymptoticScaledStaticFilter: fraction(combined, 576n),
        leadingStaticDetuningCanceled: combined === 0n,
        scale: 'multiply-by-(2*common-physical-pulse-duration/pi)^2' as const,
        weakStaticLeadingOrderOnly: true as const,
        finiteFrequencyOrPhysicalNoiseCalibrationEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-exact-RB-static-detuning-filter') ||
      !Object.is(
        p.scope,
        'exact-declared-square-quarter-turn-uniform-Clifford-RB-static-leading-filter',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original RB independent all-pair static filter differs');
    return {
      status: 'verified-exact-RB-static-detuning-filter' as const,
      certificate: { ...expected, artifactDigest: digest },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
