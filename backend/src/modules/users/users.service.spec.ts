import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { UsersService } from './users.service';

it('reads only profile fields and rejects an absent user', async () => {
  const db = { user: { findUnique: jest.fn().mockResolvedValueOnce({ id: '1' }).mockResolvedValueOnce(null) } };
  const users = new UsersService(db as unknown as PrismaService);
  expect(await users.get('1')).toEqual({ id: '1' });
  expect(db.user.findUnique.mock.calls[0][0].select).not.toHaveProperty('passwordHash');
  await expect(users.get('2')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
it('maps Prisma unique and check failures but preserves unknown errors', async () => {
  const create = jest.fn();
  const tx = { user: { create }, $executeRaw: jest.fn() };
  const users = new UsersService({
    $transaction: (work: (client: typeof tx) => Promise<unknown>) => work(tx),
  } as unknown as PrismaService);
  const add = () => users.create('A', 'a@example.com', 'hash');
  create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: '6' }));
  await expect(add()).rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
  create.mockRejectedValueOnce(new Error('database code 23514'));
  await expect(add()).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  create.mockRejectedValueOnce(new Error('other'));
  await expect(add()).rejects.toThrow('other');
});
