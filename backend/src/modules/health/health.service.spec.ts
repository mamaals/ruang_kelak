import { PrismaService } from '../../common/prisma.service';
import { HealthService } from './health.service';
it('reports availability without returning a database error to the caller', async () => {
  const check = jest.fn().mockResolvedValueOnce([1]).mockRejectedValueOnce(new Error('private'));
  const health = new HealthService({ $queryRaw: check } as unknown as PrismaService);
  expect(await health.check()).toMatchObject({ status: 'ok', db: 'up' });
  await expect(health.check()).rejects.toMatchObject({ status: 503 });
});
