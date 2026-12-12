/**
 * A problem with one row. `messages` is English, for API clients; `codes`
 * is what the web app shows, in the reader's language.
 */
export type ImportUnitRowError = {
  row: number;
  messages: string[];
  codes: {
    code: ImportRowErrorCode;
    params?: Record<string, string | number>;
  }[];
};

export type ImportRowErrorCode =
  | 'blockRequired'
  | 'entranceRequired'
  | 'floorInvalid'
  | 'numberRequired'
  | 'areaInvalid'
  | 'priceInvalid'
  | 'typeInvalid'
  | 'roomsInvalid'
  | 'finishingInvalid'
  | 'viewInvalid'
  | 'ceilingHeightInvalid'
  | 'balconyAreaInvalid'
  | 'priceNotAllowed'
  | 'duplicateInFile'
  | 'rowFailed';

/** CA-7: an existing unit whose new price was not applied because it isn't on sale. */
export type ImportKeptPrice = {
  row: number;
  block: string;
  number: string;
  status: string;
  currentPrice: number;
  filePrice: number;
};

/** E2E-23: in a preview, an existing unit whose price the file changes. */
export type ImportPriceChange = {
  row: number;
  block: string;
  number: string;
  currentPrice: number;
  filePrice: number;
  /** The importer can't approve prices: it would go for approval. */
  needsApproval: boolean;
};

export type ImportUnitsResult = {
  /** E2E-23: true when nothing was saved, only checked. */
  preview?: boolean;
  /** In a preview: the blocks the file would add to the project. */
  newBlocks?: string[];
  /** In a preview: each price the file would change. */
  priceChanges?: ImportPriceChange[];
  /** In a preview, the units that would be created; after an import, those created. */
  created: number;
  /** Existing units whose new price was applied (the importer approves prices). */
  pricesUpdated: number;
  /** Existing units whose new price now waits for an approver. */
  pricesRequested: number;
  /** Existing units whose card details (layout, finishing, view…) the file changed. */
  detailsUpdated: number;
  /** In a preview: layouts the file names that the project doesn't have yet. */
  newLayouts?: string[];
  /** Existing units the file left as they were. */
  unchanged: number;
  /** Reserved, sold or withdrawn units: their price stays. */
  keptPrices: ImportKeptPrice[];
  failed: number;
  errors: ImportUnitRowError[];
};
