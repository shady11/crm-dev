import { ConflictException } from '@nestjs/common';

/**
 * The edit was made against a schedule that has moved on: an installment in
 * it was paid or removed since, or a part-paid one is missing from it.
 */
export class PaymentScheduleChangedException extends ConflictException {
  constructor() {
    super({
      message:
        'The schedule has changed since it was opened. Reload it and try again.',
      code: 'schedule.changed',
    });
  }
}
