import type {
  CssSignedCliffordGate,
  CssSignedCliffordPreservationRequest,
  certifyCssSignedCliffordPreservation,
} from './css-signed-clifford-preservation.js';
export type CssSignedCliffordPreservationReport = ReturnType<
  typeof certifyCssSignedCliffordPreservation
>;
interface Word {
  readonly word: string;
  readonly phase: number;
}
class Cap extends Error {}
/** Independent local Pauli word multiplication, exact signed Clifford
 * conjugation and stabilizer word group enumeration. Convert to the
 * producer's canonical X^x Z^z coordinates only at the comparison. */
export function verifyCssSignedCliffordPreservation(
  input: CssSignedCliffordPreservationRequest,
  claimed: CssSignedCliffordPreservationReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    r.xChecks.length > 256 ||
    r.zChecks.length > 256 ||
    r.layers.length > 512 ||
    r.layers.reduce((s, x) => s + x.length, 0) > 4096 ||
    !safe(r.maximumWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded signed CSS replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (n > 16) return mismatch('signed CSS verifier dimension cap exceeded');
  const blank = 'I'.repeat(n),
    key = (x: Word) => x.phase + ':' + x.word,
    one = (letters: ReadonlyArray<readonly [number, string]>, phase = 0): Word => {
      const a = [...blank];
      for (const [i, w] of letters) a[i] = w;
      return { word: a.join(''), phase };
    },
    prod = (a: Word, b: Word): Word => {
      let word = '',
        phase = a.phase + b.phase;
      const seq = 'XYZ';
      for (let i = 0; i < n; i++) {
        const x = a.word[i]!,
          y = b.word[i]!;
        if (x === 'I') word += y;
        else if (y === 'I') word += x;
        else if (x === y) word += 'I';
        else {
          const j = seq.indexOf(x),
            k = seq.indexOf(y);
          phase += (j + 1) % 3 === k ? 1 : 3;
          word += seq[3 - j - k]!;
        }
      }
      return { word, phase: phase % 4 };
    },
    make = (s: string, axis: string): Word => {
      if (s.length !== n || !/^[01]+$/.test(s)) throw new RangeError('Invalid CSS check');
      return { word: [...s].map((x) => (x === '1' ? axis : 'I')).join(''), phase: 0 };
    },
    wire = (w: Word) => {
      let x = 0,
        z = 0,
        phase = w.phase;
      for (const [i, a] of [...w.word].entries()) {
        if (a === 'X' || a === 'Y') x |= 1 << i;
        if (a === 'Y' || a === 'Z') z |= 1 << i;
        if (a === 'Y') phase++;
      }
      return { xMask: String(x), zMask: String(z), phaseMod4: phase % 4 };
    };
  const X = r.xChecks.map((s) => make(s, 'X')),
    Z = r.zChecks.map((s) => make(s, 'Z')),
    generators = [...X, ...Z];
  if (X.some((x) => Z.some((z) => key(prod(x, z)) !== key(prod(z, x)))))
    throw new RangeError('Noncommuting CSS checks');
  const gates = r.layers.flatMap((layer) => {
    const used = new Set<number>();
    for (const g of layer) {
      const unary = ['h', 's', 'sdg', 'x', 'y', 'z'].includes(g.gate),
        binary = ['cx', 'cz', 'swap'].includes(g.gate);
      if (
        (!unary && !binary) ||
        g.qubits.length !== (unary ? 1 : 2) ||
        new Set(g.qubits).size !== g.qubits.length ||
        g.qubits.some((i) => !safe(i, 0, n - 1) || used.has(i))
      )
        throw new RangeError('Invalid Clifford layer');
      for (const i of g.qubits) used.add(i);
    }
    return layer;
  });
  let work = 0;
  const charge = (k: number) => {
    work += k;
    if (work > r.maximumWork) throw new Cap();
  };
  try {
    const G = new Map([[key({ word: blank, phase: 0 }), { word: blank, phase: 0 }]]);
    for (const g of generators) {
      charge(G.size);
      for (const w of [...G.values()]) {
        const a = prod(w, g);
        G.set(key(a), a);
      }
    }
    const logicalQubits = n - Math.log2(G.size);
    if (logicalQubits < 1 || G.has('2:' + blank))
      throw new RangeError('Invalid signed stabilizer group');
    function local(q: number, axis: string, g: CssSignedCliffordGate): Word {
      const a = g.qubits[0]!,
        b = g.qubits[1] ?? -1;
      if (axis === 'I') return { word: blank, phase: 0 };
      if (g.gate === 'swap') return one([[q === a ? b : q === b ? a : q, axis]]);
      if (g.gate === 'cx' || g.gate === 'cz') {
        const ux =
            g.gate === 'cx' && q === a
              ? one([
                  [a, 'X'],
                  [b, 'X'],
                ])
              : g.gate === 'cz' && (q === a || q === b)
                ? one([
                    [q, 'X'],
                    [q === a ? b : a, 'Z'],
                  ])
                : one([[q, 'X']]),
          uz =
            g.gate === 'cx' && q === b
              ? one([
                  [a, 'Z'],
                  [b, 'Z'],
                ])
              : one([[q, 'Z']]);
        if (axis === 'X') return ux;
        if (axis === 'Z') return uz;
        const y = prod(ux, uz);
        return { ...y, phase: (y.phase + 1) % 4 };
      }
      if (q !== a) return one([[q, axis]]);
      if (g.gate === 'h')
        return one([[q, axis === 'X' ? 'Z' : axis === 'Z' ? 'X' : 'Y']], axis === 'Y' ? 2 : 0);
      if (g.gate === 's')
        return one([[q, axis === 'X' ? 'Y' : axis === 'Y' ? 'X' : 'Z']], axis === 'Y' ? 2 : 0);
      if (g.gate === 'sdg')
        return one([[q, axis === 'X' ? 'Y' : axis === 'Y' ? 'X' : 'Z']], axis === 'X' ? 2 : 0);
      return one([[q, axis]], axis.toLowerCase() === g.gate ? 0 : 2);
    }
    const rows = generators.map((g, i) => {
      let w = g;
      for (const gate of gates) {
        charge(2 * n);
        let result: Word = { word: blank, phase: w.phase };
        for (const [q, a] of [...w.word].entries()) result = prod(result, local(q, a, gate));
        w = result;
      }
      const positive = G.has(key(w)),
        unsigned = positive || G.has(key({ ...w, phase: (w.phase + 2) % 4 }));
      return {
        kind: i < X.length ? 'X' : 'Z',
        sourceIndex: i < X.length ? i : i - X.length,
        input: wire(g),
        conjugated: wire(w),
        positiveStabilizerMember: positive,
        unsignedStabilizerMember: unsigned,
      };
    });
    const preservation = rows.every((x) => x.positiveStabilizerMember);
    if (
      !Object.is(p.status, 'certified-CSS-signed-Clifford-preservation-census') ||
      !Object.is(p.scope, 'finite-CSS-signed-Clifford-code-preservation') ||
      JSON.stringify([
        c.logicalQubits,
        c.stabilizerGroupSize,
        c.rows,
        c.codePreservationEstablished,
        c.work,
        c.hardwareExecuted,
      ]) !== JSON.stringify([logicalQubits, G.size, rows, preservation, work, false])
    )
      return mismatch('signed stabilizer image census differs');
    return {
      status: 'verified-CSS-signed-Clifford-preservation' as const,
      certificate: {
        logicalQubits,
        codePreservationEstablished: preservation,
        stabilizerGroupSize: G.size,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Cap)
      return { status: 'CSS-signed-Clifford-replay-work-cap-withheld' as const, certificate: null };
    throw e;
  }
}
