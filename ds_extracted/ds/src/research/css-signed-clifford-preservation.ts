export interface CssSignedCliffordGate {
  readonly gate: 'h' | 's' | 'sdg' | 'x' | 'y' | 'z' | 'cx' | 'cz' | 'swap';
  readonly qubits: readonly number[];
}
export interface CssSignedCliffordPreservationRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly layers: ReadonlyArray<readonly CssSignedCliffordGate[]>;
  readonly maximumWork: number;
}
interface P {
  readonly x: number;
  readonly z: number;
  readonly phase: number;
}
class SignedCap extends Error {}
/** Exact signed symplectic conjugation of every CSS stabilizer generator
 * by a finite Clifford circuit. Positive group membership, not merely
 * unsigned normalizer membership, establishes code preservation. */
export function certifyCssSignedCliffordPreservation(input: CssSignedCliffordPreservationRequest) {
  const r = structuredClone(input),
    n = r.qubits,
    scope = 'finite-CSS-signed-Clifford-code-preservation' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    r.xChecks.length > 256 ||
    r.zChecks.length > 256 ||
    r.layers.length > 512 ||
    r.layers.reduce((s, x) => s + x.length, 0) > 4096 ||
    !safe(r.maximumWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded signed CSS circuit');
  if (n > 16)
    return { status: 'CSS-signed-Clifford-qubit-cap-withheld' as const, scope, certificate: null };
  const parse = (s: string) => {
      if (s.length !== n || !/^[01]+$/.test(s)) throw new RangeError('Invalid CSS check row');
      return [...s].reduce((a, b, i) => a | (b === '1' ? 1 << i : 0), 0);
    },
    parity = (x: number) => {
      let y = 0;
      while (x) {
        x &= x - 1;
        y ^= 1;
      }
      return y;
    },
    product = (a: P, b: P): P => ({
      x: a.x ^ b.x,
      z: a.z ^ b.z,
      phase: (a.phase + b.phase + 2 * parity(a.z & b.x)) % 4,
    }),
    key = (p: P) => p.x + ':' + p.z + ':' + p.phase,
    wire = (p: P) => ({ xMask: String(p.x), zMask: String(p.z), phaseMod4: p.phase });
  const X = r.xChecks.map(parse),
    Z = r.zChecks.map(parse);
  if (X.some((a) => Z.some((b) => parity(a & b)))) throw new RangeError('Noncommuting CSS checks');
  const gates = r.layers.flatMap((layer) => {
    const used = new Set<number>();
    for (const g of layer) {
      const one = ['h', 's', 'sdg', 'x', 'y', 'z'].includes(g.gate),
        two = ['cx', 'cz', 'swap'].includes(g.gate);
      if (
        (!one && !two) ||
        g.qubits.length !== (one ? 1 : 2) ||
        new Set(g.qubits).size !== g.qubits.length ||
        g.qubits.some((q) => !safe(q, 0, n - 1) || used.has(q))
      )
        throw new RangeError('Invalid Clifford gate or layer overlap');
      for (const q of g.qubits) used.add(q);
    }
    return layer;
  });
  const generators = [
    ...X.map((x) => ({ x, z: 0, phase: 0 })),
    ...Z.map((z) => ({ x: 0, z, phase: 0 })),
  ];
  let work = 0;
  const charge = (k: number) => {
    work += k;
    if (work > r.maximumWork) throw new SignedCap();
  };
  try {
    const group = new Map<string, P>();
    group.set('0:0:0', { x: 0, z: 0, phase: 0 });
    for (const g of generators) {
      charge(group.size);
      for (const p of [...group.values()]) {
        const u = product(p, g);
        group.set(key(u), u);
      }
    }
    const logicalQubits = n - Math.log2(group.size);
    if (logicalQubits < 1 || !Number.isInteger(logicalQubits) || group.has('0:0:2'))
      throw new RangeError('Invalid CSS stabilizer group');
    function image(i: number, axis: 'X' | 'Z', g: CssSignedCliffordGate): P {
      const a = g.qubits[0]!,
        b = g.qubits[1] ?? -1,
        bit = 1 << i,
        A = 1 << a,
        B = b < 0 ? 0 : 1 << b,
        ordinary: P = axis === 'X' ? { x: bit, z: 0, phase: 0 } : { x: 0, z: bit, phase: 0 };
      if (g.gate === 'swap' && (i === a || i === b))
        return axis === 'X'
          ? { x: i === a ? B : A, z: 0, phase: 0 }
          : { x: 0, z: i === a ? B : A, phase: 0 };
      if (g.gate === 'cx') {
        if (axis === 'X' && i === a) return { x: A | B, z: 0, phase: 0 };
        if (axis === 'Z' && i === b) return { x: 0, z: A | B, phase: 0 };
        return ordinary;
      }
      if (g.gate === 'cz' && axis === 'X' && (i === a || i === b))
        return { x: bit, z: i === a ? B : A, phase: 0 };
      if (i !== a) return ordinary;
      if (g.gate === 'h') return axis === 'X' ? { x: 0, z: A, phase: 0 } : { x: A, z: 0, phase: 0 };
      if ((g.gate === 's' || g.gate === 'sdg') && axis === 'X')
        return { x: A, z: A, phase: g.gate === 's' ? 1 : 3 };
      if ((g.gate === 'x' && axis === 'Z') || (g.gate === 'z' && axis === 'X') || g.gate === 'y')
        return { ...ordinary, phase: 2 };
      return ordinary;
    }
    function conjugate(p: P, g: CssSignedCliffordGate) {
      charge(2 * n);
      let value: P = { x: 0, z: 0, phase: p.phase };
      for (let i = 0; i < n; i++) if (p.x & (1 << i)) value = product(value, image(i, 'X', g));
      for (let i = 0; i < n; i++) if (p.z & (1 << i)) value = product(value, image(i, 'Z', g));
      return value;
    }
    const rows = generators.map((g, i) => {
      const result = gates.reduce(conjugate, g);
      return {
        kind: i < X.length ? ('X' as const) : ('Z' as const),
        sourceIndex: i < X.length ? i : i - X.length,
        input: wire(g),
        conjugated: wire(result),
        positiveStabilizerMember: group.has(key(result)),
        unsignedStabilizerMember:
          group.has(key(result)) || group.has(key({ ...result, phase: (result.phase + 2) % 4 })),
      };
    });
    return {
      status: 'certified-CSS-signed-Clifford-preservation-census' as const,
      scope,
      certificate: {
        logicalQubits,
        stabilizerGroupSize: group.size,
        rows,
        codePreservationEstablished: rows.every((x) => x.positiveStabilizerMember),
        work,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof SignedCap)
      return { status: 'CSS-signed-Clifford-work-cap-withheld' as const, scope, certificate: null };
    throw e;
  }
}
