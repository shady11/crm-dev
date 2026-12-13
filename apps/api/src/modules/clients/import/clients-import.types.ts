export type ClientImportErrorCode =
  | 'fullNameRequired'
  | 'phoneRequired'
  | 'phoneInvalid'
  | 'emailInvalid'
  | 'pinInvalid'
  | 'birthDateInvalid'
  | 'duplicateInFile'
  | 'otherBranch'
  | 'rowFailed';

export type ClientImportRowError = {
  row: number;
  codes: {
    code: ClientImportErrorCode;
    params?: Record<string, string | number>;
  }[];
};

export type ImportClientsResult = {
  preview: boolean;
  /** New clients. */
  created: number;
  /** Existing clients (same phone) whose blank fields the file filled in. */
  updated: number;
  /** Existing clients the file had nothing new for. */
  unchanged: number;
  failed: number;
  errors: ClientImportRowError[];
};
