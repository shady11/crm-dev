import { UnprocessableEntityException } from '@nestjs/common';

export type ContractClientField = 'passport' | 'pin';

const FIELD_LABELS: Record<ContractClientField, string> = {
  passport: 'passport number',
  pin: 'personal number (PIN)',
};

/**
 * A sale contract names the buyer by their ID document, so it can't be
 * signed for a client whose card lacks it. `missing` lets the UI point at
 * the exact fields to fill in.
 */
export class ClientDetailsMissingException extends UnprocessableEntityException {
  /** `coBuyer` set: the gap is on a co-buyer's card, not the primary buyer's. */
  constructor(
    missing: ContractClientField[],
    coBuyer?: { id: string; fullName: string },
  ) {
    const fields = missing.map((f) => FIELD_LABELS[f]).join(' and ');
    super({
      message: coBuyer
        ? `Add the ${fields} of co-buyer ${coBuyer.fullName} before signing the contract.`
        : `Add the client's ${fields} before signing the contract.`,
      missing,
      ...(coBuyer && { clientId: coBuyer.id, clientName: coBuyer.fullName }),
    });
  }
}
