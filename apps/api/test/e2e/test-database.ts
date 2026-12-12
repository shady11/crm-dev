/**
 * Where the e2e suite runs, and the guard that keeps it from running
 * anywhere else.
 *
 * The suite drops and recreates the whole `public` schema before it starts,
 * so pointing it at the dev database (or, worse, a client's) would wipe it.
 * It therefore never reads DATABASE_URL: it only takes E2E_DATABASE_URL, and
 * only if the database name says it is a throwaway one.
 */
export const DEFAULT_E2E_DATABASE_URL =
  'postgresql://postgres:password@localhost:5432/crm_e2e';

const THROWAWAY_NAME = /(_e2e|_test)$/;

export function e2eDatabaseUrl(): string {
  const url = process.env.E2E_DATABASE_URL?.trim() || DEFAULT_E2E_DATABASE_URL;
  const name = databaseName(url);

  if (!THROWAWAY_NAME.test(name)) {
    throw new Error(
      `E2E_DATABASE_URL points at database "${name}". The e2e suite wipes ` +
        'the database it runs against, so it only accepts one whose name ' +
        'ends in _e2e or _test.',
    );
  }

  return url;
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

/** Same server, the always-present maintenance database. */
export function maintenanceUrl(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = '/postgres';
  return parsed.toString();
}
