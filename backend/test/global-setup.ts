import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { testDatabaseUrl } from './test-database';

export default async function setup() {
  const target = testDatabaseUrl();
  const admin = new URL(target);
  admin.pathname = '/postgres';
  admin.search = '';
  const client = new Client({ connectionString: admin.href, connectionTimeoutMillis: 4000 });
  try { await client.connect(); }
  catch { throw new Error('Cannot connect to PostgreSQL for ruang_kelak_test. Check TEST_DATABASE_URL and run pnpm db:up.'); }
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', ['ruang_kelak_test']);
    if (!exists.rowCount) {
      try { await client.query('CREATE DATABASE ruang_kelak_test'); }
      catch (err) { if ((err as { code?: string }).code !== '42P04') throw err; }
    }
  } finally { await client.end(); }
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    cwd: resolve(__dirname, '..'), stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: target.href },
  });
}
