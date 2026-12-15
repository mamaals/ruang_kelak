import 'dotenv/config';

export function testDatabaseUrl() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://ruang_kelak:local-development-only@localhost:5432/ruang_kelak_test');
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.pathname !== '/ruang_kelak_test' ||
      [...url.searchParams].some(([k, v]) => !(k === 'schema' && v === 'public')))
    throw new Error('Tests require a dedicated ruang_kelak_test database in the public schema');
  return url;
}
