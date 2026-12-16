import { assertDemoSeedAllowed } from './seed-demo';

it('refuses production before querying the database', async () => {
  const databaseName = jest.fn().mockResolvedValue('ruang_kelak_dev');
  await expect(assertDemoSeedAllowed('production', databaseName)).rejects.toThrow('disabled in production');
  expect(databaseName).not.toHaveBeenCalled();
});

it.each(['ruang_kelak_test', undefined])('refuses database %s', async name => {
  const databaseName = jest.fn().mockResolvedValue(name);
  await expect(assertDemoSeedAllowed('development', databaseName)).rejects.toThrow('requires a non-test database');
  expect(databaseName).toHaveBeenCalledTimes(1);
});

it('accepts a confirmed development database', async () => {
  await expect(assertDemoSeedAllowed('development', async () => 'ruang_kelak_dev')).resolves.toBeUndefined();
});
