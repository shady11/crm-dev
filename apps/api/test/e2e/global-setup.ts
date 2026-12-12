import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { Client } from 'pg';
import { databaseName, e2eDatabaseUrl, maintenanceUrl } from './test-database';

const API_ROOT = path.resolve(__dirname, '../..');

/**
 * Gives every run the same starting point: an existing-or-new throwaway
 * database, an empty schema, every migration applied exactly as `migrate
 * deploy` would on a server, then the fixtures in ./seed.ts.
 */
export default async function globalSetup(): Promise<void> {
  const url = e2eDatabaseUrl();
  const name = databaseName(url);

  const admin = new Client({ connectionString: maintenanceUrl(url) });
  await admin.connect();
  try {
    const exists = await admin.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [name],
    );
    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
    }
  } finally {
    await admin.end();
  }

  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('DROP SCHEMA IF EXISTS public CASCADE');
    await db.query('CREATE SCHEMA public');
  } finally {
    await db.end();
  }

  const env = { ...process.env, DATABASE_URL: url };
  // Quiet unless it fails: 60-odd "Applying migration" lines on every run
  // bury the test output.
  const run = (args: string[]) => {
    try {
      execFileSync('npx', args, { cwd: API_ROOT, env, stdio: 'pipe' });
    } catch (error) {
      const { stdout, stderr } = error as { stdout?: Buffer; stderr?: Buffer };
      process.stderr.write(stdout ?? '');
      process.stderr.write(stderr ?? '');
      throw new Error(`e2e setup failed: npx ${args.join(' ')}`);
    }
  };

  run(['prisma', 'migrate', 'deploy']);
  run(['tsx', 'test/e2e/seed.ts']);
}
