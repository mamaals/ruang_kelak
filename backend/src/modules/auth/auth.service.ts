import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { CONFIG, Config } from '../../common/config/env';
import { prismaErrorCode } from '../../common/db-errors';
import { ApiError } from '../../common/errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { Profile, UsersService } from '../users/users.service';
import { LoginDto, RegisterDto } from './auth.dto';
import { jwtScope } from './guards';
import { PasswordHasher } from './password-hasher';
import { LoginFailures } from './login-failures';

const logoutRetryCodes = new Set(['P2028', 'P2034', 'P1017', 'P2024']);

type LockedToken = {
  id: string; user_id: string; family_id: string; expires_at: Date; absolute_expires_at: Date;
  revoked_at: Date | null; replaced_by_token_id: string | null;
};

@Injectable()
export class AuthService implements OnModuleInit {
  private dummyHash!: string;
  private readonly logger = new Logger(AuthService.name);
  constructor(private readonly db: PrismaService, private readonly users: UsersService,
    private readonly passwords: PasswordHasher, private readonly jwt: JwtService,
    private readonly failures: LoginFailures, @Inject(CONFIG) private readonly config: Config) {}

  async onModuleInit() { this.dummyHash = await this.passwords.hash(randomBytes(32).toString('hex')); }

  async register({ name, email, password }: RegisterDto) {
    return { user: await this.users.create(name, email, await this.passwords.hash(password)) };
  }

  private digest(raw: string) {
    return createHmac('sha256', this.config.pepper).update(raw).digest('hex');
  }

  private async issue(db: Pick<Prisma.TransactionClient, 'refreshToken'>, userId: string,
    familyId: string, absoluteExpiresAt: Date) {
    const raw = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Math.min(Date.now() + this.config.refreshMs, absoluteExpiresAt.getTime()));
    const { id } = await db.refreshToken.create({
      data: { userId, familyId, absoluteExpiresAt, expiresAt, tokenHash: this.digest(raw) }, select: { id: true },
    });
    return { id, raw, expiresAt };
  }

  private session(user: Profile) {
    const accessToken = this.jwt.sign({ sub: user.id, jti: randomUUID(), type: 'access' }, {
      ...jwtScope, algorithm: 'HS256', secret: this.config.accessSecret, expiresIn: this.config.accessTtl,
    });
    return { user, accessToken, expiresIn: this.config.accessTtl };
  }

  async login({ email, password }: LoginDto) {
    this.failures.check(email);
    const record = await this.users.credentials(email);
    const valid = await this.passwords.verify(record?.passwordHash ?? this.dummyHash, password);
    if (!record || !valid) {
      this.failures.fail(email);
      throw new ApiError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }
    this.failures.clear(email);
    const { id, name, createdAt } = record;
    const refresh = await this.issue(this.db, id, randomUUID(), new Date(Date.now() + this.config.absoluteMs));
    return { refresh, body: this.session({ id, name, email: record.email, createdAt }) };
  }

  private async lockToken(tx: Prisma.TransactionClient, digest: string) {
    // A stable user row serializes logout/replay against rotations of different tokens in a family.
    // NO KEY UPDATE also lets foreign-key inserts reference the user.
    await tx.$queryRaw`SELECT id FROM users WHERE id =
      (SELECT user_id FROM refresh_tokens WHERE token_hash = ${digest}) FOR NO KEY UPDATE`;
    const [row] = await tx.$queryRaw<LockedToken[]>`SELECT id, user_id, family_id, expires_at,
      absolute_expires_at, revoked_at, replaced_by_token_id FROM refresh_tokens
      WHERE token_hash = ${digest} FOR UPDATE`;
    return row;
  }

  private revokeFamily(tx: Prisma.TransactionClient, familyId: string) {
    return tx.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async refresh(raw?: string) {
    const invalid = () => new ApiError('REFRESH_TOKEN_INVALID', 'Refresh token is invalid', 401);
    if (typeof raw !== 'string' || !/^[\w-]{43}$/.test(raw)) throw invalid();
    const digest = this.digest(raw);
    const result = await this.db.$transaction(async tx => {
      const row = await this.lockToken(tx, digest);
      const now = new Date();
      if (!row || row.absolute_expires_at <= now) return { outcome: 'INVALID' } as const;
      if (row.revoked_at || row.replaced_by_token_id) {
        await this.revokeFamily(tx, row.family_id);
        return { outcome: 'REUSED', familyId: row.family_id } as const;
      }
      if (row.expires_at <= now) return { outcome: 'INVALID' } as const;
      const refresh = await this.issue(tx, row.user_id, row.family_id, row.absolute_expires_at);
      await tx.refreshToken.update({ where: { id: row.id }, data: { revokedAt: now, replacedByTokenId: refresh.id } });
      return { outcome: 'ROTATED', userId: row.user_id, refresh } as const;
    }, transactionOptions);
    if (result.outcome === 'REUSED') this.logger.warn({ familyId: result.familyId }, 'Refresh token reuse');
    if (result.outcome !== 'ROTATED') throw invalid();
    return { refresh: result.refresh, body: this.session(await this.users.get(result.userId)) };
  }

  async logout(raw?: string) {
    if (typeof raw !== 'string' || !/^[\w-]{43}$/.test(raw)) return;
    const digest = this.digest(raw);
    const revoke = () => this.db.$transaction(async tx => {
      const row = await this.lockToken(tx, digest);
      if (row) await this.revokeFamily(tx, row.family_id);
    }, transactionOptions);

    try {
      await revoke();
    } catch (error) {
      const code = prismaErrorCode(error);
      if (!code || !logoutRetryCodes.has(code)) throw error;
      this.logger.warn({ prismaCode: code }, 'Retrying logout after transient error');
      await revoke();
    }
  }
}
