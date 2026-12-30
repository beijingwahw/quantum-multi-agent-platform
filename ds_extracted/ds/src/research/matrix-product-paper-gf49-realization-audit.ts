import {
  createQuadraticFiniteField,
  type QuadraticFiniteFieldRequest,
} from './quadratic-finite-field.js';
import { certifyQuadraticHermitianDualContainment } from './quadratic-hermitian-dual-containment.js';
import type { QuadraticGrsMatrixProductEqualityRequest } from './quadratic-grs-matrix-product-equality-criterion.js';
type Symbol = readonly [kind: 'power' | 'scalar', value: number];
const pow = (value: number): Symbol => ['power', value];
const int = (value: number): Symbol => ['scalar', value];
/** Reconstruct only unambiguous explicit generators (5.6), (5.7), (5.8)
 * in arXiv:2612.47182 and audit all primitive GF(49) realizations.
 * Compare exact Hermitian dimensions with the printed table, without
 * inferring a distance or silently correcting ambiguous labels. */
export function auditMatrixProductPaperGf49Realizations(example: 'G6' | 'G7' | 'G8') {
  const data = {
    G6: {
      pointExponents: [...Array.from({ length: 19 }, (_, i) => i), 21, 23],
      k1: 16,
      k2: 12,
      b: 15,
      v: [
        pow(0),
        pow(9),
        int(4),
        pow(18),
        pow(30),
        pow(46),
        int(5),
        pow(18),
        pow(22),
        int(3),
        pow(3),
        pow(25),
        pow(9),
        int(3),
        pow(41),
        pow(29),
        pow(18),
        pow(5),
        pow(30),
        pow(19),
        pow(11),
      ],
      tableLength: 42,
      tableDimension: 12,
      tableDistance: 12,
    },
    G7: {
      pointExponents: [...Array.from({ length: 20 }, (_, i) => i), 21, 22],
      k1: 17,
      k2: 13,
      b: 9,
      v: [
        pow(0),
        pow(38),
        pow(3),
        pow(3),
        pow(46),
        pow(20),
        int(3),
        pow(31),
        pow(12),
        pow(26),
        pow(27),
        pow(6),
        pow(21),
        pow(17),
        pow(4),
        pow(14),
        pow(20),
        pow(10),
        pow(39),
        int(5),
        pow(31),
        pow(28),
      ],
      tableLength: 42,
      tableDimension: 14,
      tableDistance: 11,
    },
    G8: {
      pointExponents: [...Array.from({ length: 21 }, (_, i) => i), 25],
      k1: 17,
      k2: 12,
      b: 27,
      v: [
        pow(0),
        pow(41),
        pow(19),
        pow(31),
        pow(28),
        int(5),
        pow(12),
        pow(31),
        pow(11),
        pow(31),
        pow(9),
        int(5),
        pow(13),
        pow(7),
        pow(1),
        pow(11),
        pow(6),
        pow(33),
        int(2),
        pow(9),
        pow(22),
        pow(25),
      ],
      tableLength: 44,
      tableDimension: 16,
      tableDistance: 11,
    },
  }[example];
  if (Object.is(data, undefined)) throw new RangeError('Unrecognized published GF(49) example');
  const realizations: Array<{
    field: QuadraticFiniteFieldRequest;
    contained: boolean;
    quantumDimension: number | null;
  }> = [];
  let request: Omit<
      QuadraticGrsMatrixProductEqualityRequest,
      'maxMinimumSupports' | 'maxHalfAssignments'
    > | null = null,
    dualProof: ReturnType<typeof certifyQuadraticHermitianDualContainment> | null = null;
  for (let linear = 0; linear < 7; linear++)
    for (let constant = 1; constant < 7; constant++) {
      const field = { prime: 7, linear, constant };
      let F: ReturnType<typeof createQuadraticFiniteField>;
      try {
        F = createQuadraticFiniteField(field);
      } catch (e) {
        if (e instanceof RangeError && e.message.includes('reducible')) continue;
        throw e;
      }
      const u = 7;
      if (F.power(u, 48) !== 1 || F.power(u, 24) === 1 || F.power(u, 16) === 1) continue;
      const points = data.pointExponents.map((i) => F.power(u, i)),
        v = data.v.map(([kind, x]) => (kind === 'power' ? F.power(u, x) : x)),
        sec = points.map(F.conjugate),
        A = [
          [1, F.power(u, 3)],
          [1, F.power(u, data.b)],
        ],
        G1 = Array.from({ length: data.k1 }, (_, i) => points.map((x) => F.power(x, i))),
        G2 = Array.from({ length: data.k2 }, (_, i) =>
          sec.map((x, j) => F.multiply(F.power(x, i), v[j]!)),
        ),
        G = [
          ...G1.map((row) => A[0]!.flatMap((a) => row.map((x) => F.multiply(a, x)))),
          ...G2.map((row) => A[1]!.flatMap((a) => row.map((x) => F.multiply(a, x)))),
        ],
        dual = certifyQuadraticHermitianDualContainment({ field, generator: G });
      realizations.push({
        field,
        contained: dual.certificate.hermitianDualContaining,
        quantumDimension: dual.certificate.quantumDimension,
      });
      if (request === null && dual.certificate.hermitianDualContaining) {
        request = {
          field,
          first: {
            evaluationPoints: points,
            multipliers: Array<number>(points.length).fill(1),
            dimension: data.k1,
          },
          second: { evaluationPoints: sec, multipliers: v, dimension: data.k2 },
          definingMatrix: A,
        };
        dualProof = dual;
      }
    }
  const n = data.pointExponents.length;
  if (request === null || dualProof === null)
    return {
      status: 'paper-GF49-no-dual-containing-primitive-realization' as const,
      certificate: {
        example,
        realizations,
        request: null,
        dualProof: null,
        quantumLength: 2 * n,
        quantumDimension: null,
        quantumDistanceEstablished: false as const,
      },
    };
  return {
    status: 'certified-published-GF49-generator-dimension-audit' as const,
    certificate: {
      example,
      realizations,
      request,
      dualProof,
      quantumAlphabet: 7,
      quantumLength: 2 * n,
      quantumDimension: dualProof.certificate.quantumDimension,
      standardClassicalLowerBound: Math.min(2 * (n - data.k1 + 1), n - data.k2 + 1),
      tableReported: {
        length: data.tableLength,
        dimension: data.tableDimension,
        distance: data.tableDistance,
      },
      tableLengthAndDimensionMatch:
        2 * n === data.tableLength &&
        dualProof.certificate.quantumDimension === data.tableDimension,
      quantumDistanceEstablished: false as const,
    },
  };
}
