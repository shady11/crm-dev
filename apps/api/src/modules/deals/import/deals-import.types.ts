export type DealImportErrorCode =
  | 'projectRequired'
  | 'unitRequired'
  | 'projectNotFound'
  | 'blockNotFound'
  | 'unitNotFound'
  | 'unitAmbiguous'
  | 'unitNotAvailable'
  | 'unitInFile'
  | 'phoneRequired'
  | 'phoneInvalid'
  | 'clientNotFound'
  | 'clientOtherBranch'
  | 'salePriceInvalid'
  | 'statusInvalid'
  | 'financingInvalid'
  | 'contractRequired'
  | 'contractDateInvalid'
  | 'reservedAtInvalid'
  | 'paidAtInvalid'
  | 'firstPaymentDateInvalid'
  | 'dateInFuture'
  | 'paidInvalid'
  | 'paidExceedsPrice'
  | 'completedNotPaid'
  | 'methodInvalid'
  | 'installmentsInvalid'
  | 'intervalInvalid'
  | 'firstPaymentDateRequired'
  | 'scheduleOnlyActive'
  | 'nothingToSchedule'
  | 'managerNotFound'
  | 'rowFailed';

export type DealImportWarningCode =
  'clientCreated' | 'overdueInstallments' | 'fullyPaidCompleted' | 'noSchedule';

export type DealImportIssue<C extends string> = {
  row: number;
  codes: { code: C; params?: Record<string, string | number> }[];
};

export type ImportDealsResult = {
  preview: boolean;
  created: number;
  /** New clients made for phones the company didn't know. */
  clientsCreated: number;
  failed: number;
  errors: DealImportIssue<DealImportErrorCode>[];
  /** Imported anyway, but worth a look. */
  warnings: DealImportIssue<DealImportWarningCode>[];
};
