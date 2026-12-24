/**
 * The fixed world every e2e test starts from. ./seed.ts writes it; the specs
 * read the same constants, so a test names "Alpha's third unit" instead of
 * looking it up.
 *
 * Two tenants on purpose: Alpha carries the scenarios, Beta exists so every
 * cross-company read and write can be tried and refused.
 *
 * Units are handed out per spec file (see UNITS) so the files never fight
 * over the same apartment, whatever order jest runs them in.
 */

export const PASSWORD = 'E2e-Passw0rd';

export const COMPANY_TIME_ZONE = 'Asia/Bishkek';

const id = (n: number) =>
  `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

export const ALPHA = {
  companyId: id(1001),
  branchId: id(1002),
  projectId: id(1003),
  blockId: id(1004),
  entranceId: id(1005),
  floorId: id(1006),
  users: {
    admin: { id: id(1101), email: 'admin@alpha.test' },
    manager: { id: id(1102), email: 'manager@alpha.test' },
    finance: { id: id(1103), email: 'finance@alpha.test' },
    // Only the auth spec signs in as this one: it changes the password.
    rotating: { id: id(1104), email: 'rotating@alpha.test' },
    // Changes list prices, but each change waits for approval.
    head: { id: id(1105), email: 'head@alpha.test' },
  },
  clients: {
    // passport + PIN filled in: a contract can be signed for them.
    complete: { id: id(1201), fullName: 'Aibek Complete' },
    // No passport: signing must be refused.
    incomplete: { id: id(1202), fullName: 'Nurlan Incomplete' },
  },
  unitPrice: 50_000,
};

/** Alpha's units, 18 in all, numbered 101..118. */
export const alphaUnit = (n: number) => id(1300 + n);

export const UNITS = {
  deals: [1, 2, 3, 4],
  payments: [5, 6, 18],
  exports: [7],
  isolation: [8],
  repricing: [9, 10],
  // Only its card details change, which nothing else here reads.
  card: [10],
  coBuyers: [11],
  // Booked by a file, not a form.
  dealsImport: [12, 13, 14],
  offset: [15],
  handover: [16, 17],
} as const;

export const BETA = {
  companyId: id(2001),
  branchId: id(2002),
  projectId: id(2003),
  blockId: id(2004),
  entranceId: id(2005),
  floorId: id(2006),
  // On a plan without Excel export, so the feature gate is exercised too.
  planId: id(2007),
  users: {
    admin: { id: id(2101), email: 'admin@beta.test' },
  },
  clients: {
    complete: { id: id(2201), fullName: 'Beta Client' },
  },
  unitId: id(2301),
  unitPrice: 70_000,
};
