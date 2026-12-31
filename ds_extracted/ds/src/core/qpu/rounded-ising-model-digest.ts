import { createHash } from 'node:crypto';
import { decodeCouplingKey, type IsingModel } from '../quantum-optimizer.js';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
/** Identity of the actual rounded host Ising polynomial, including its
 * irrelevant-to-argmin offset. Preserve the established map iteration
 * order used by the exact separation certificate. No device calibration. */
export function digestRoundedHostIsing(model: IsingModel) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        n: model.nqubits,
        h: model.h.map((v) => exactBinary64Units(v).toString()),
        J: [...model.J].map(([key, value]) => {
          const { q1, q2 } = decodeCouplingKey(key, model.nqubits);
          return [q1, q2, exactBinary64Units(value).toString()];
        }),
        offset: exactBinary64Units(model.offset).toString(),
      }),
    )
    .digest('hex');
}
