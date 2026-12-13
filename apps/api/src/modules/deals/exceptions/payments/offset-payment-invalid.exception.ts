import { BadRequestException } from '@nestjs/common';

/**
 * A set-off needs a note saying what was taken in place of money, and is
 * valued in the company currency: there is no foreign cash to count.
 */
export class OffsetPaymentInvalidException extends BadRequestException {
  constructor(reason: 'noteRequired' | 'noForeignCurrency') {
    super({
      message:
        reason === 'noteRequired'
          ? 'Say in the note what was taken instead of money (goods, work, property).'
          : 'A set-off is valued in the company currency; it has no foreign amount.',
      code: `offset.${reason}`,
    });
  }
}
