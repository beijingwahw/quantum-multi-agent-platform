import { performance } from 'node:perf_hooks';
import { BackendError } from '../../utils/errors.js';

/** Elapsed execution budgets must not follow NTP/manual wall-clock shifts.
 * The clock argument is an explicit deterministic-test seam; production
 * uses the platform monotonic high-resolution clock.
 */
export const monotonicQpuClock = () => performance.now();
export class QpuElapsedDeadline {
  private readonly started: number;
  private last: number;
  private readonly timeoutMs: number;
  private readonly clock: () => number;
  private readonly label: string;
  constructor(timeoutMs: number, clock: () => number, label: string) {
    this.timeoutMs = timeoutMs;
    this.clock = clock;
    this.label = label;
    this.started = this.last = clock();
    if (
      !Number.isFinite(this.started) ||
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > 2_147_483_647
    )
      throw new BackendError(label + ' invalid elapsed budget');
  }
  remaining(): number {
    const now = this.clock();
    if (!Number.isFinite(now) || now < this.last)
      throw new BackendError(this.label + ' invalid monotonic clock');
    this.last = now;
    // AbortSignal.timeout takes an integer. Rounding down is conservative;
    // do not extend the declared deadline by rounding a fractional budget up.
    const remaining = Math.floor(this.timeoutMs - (now - this.started));
    if (remaining <= 0) throw new BackendError(this.label + ' timed out');
    return remaining;
  }
}
