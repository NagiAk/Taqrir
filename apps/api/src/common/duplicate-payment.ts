import { ConflictException } from '@nestjs/common';

/** The same payment sent again this soon is probably a retry after an error, not a second one. */
export const samePaymentSince = () => new Date(Date.now() - 10 * 60_000);

export const duplicatePayment = () =>
  new ConflictException({
    message: 'Ce paiement vient déjà d’être enregistré.',
    code: 'duplicate_payment',
  });
