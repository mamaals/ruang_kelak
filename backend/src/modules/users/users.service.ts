import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiError } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';

const profile = { id: true, email: true, name: true, createdAt: true } as const;
export type Profile = Prisma.UserGetPayload<{ select: typeof profile }>;

@Injectable()
export class UsersService {
  constructor(private readonly db: PrismaService) {}
  async create(name: string, email: string, passwordHash: string) {
    try {
      return await this.db.user.create({ data: { name, email, passwordHash }, select: profile });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ApiError('EMAIL_ALREADY_EXISTS', 'Email is already registered', 409);
      // Prisma 6 can wrap a PostgreSQL check violation in an unknown request error.
      if (error instanceof Error && (('code' in error && error.code === '23514') ||
          /\b23514\b|users_email_lower_chk/.test(error.message)))
        throw new ApiError('VALIDATION_ERROR', 'Request validation failed', 400, [{ field: 'email', message: 'Invalid email' }]);
      throw error;
    }
  }
  credentials(email: string) {
    return this.db.user.findUnique({ where: { email }, select: { ...profile, passwordHash: true } });
  }
  async get(id: string) {
    const user = await this.db.user.findUnique({ where: { id }, select: profile });
    if (!user) throw new ApiError('UNAUTHORIZED', 'Authentication required', 401);
    return user;
  }
}
