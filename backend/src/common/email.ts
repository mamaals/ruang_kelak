import { Transform } from 'class-transformer';
import { Prisma } from '@prisma/client';

export function normalizeEmail(raw: string) { return raw.trim().toLowerCase(); }

export const NormalizeEmail = () => Transform(({ value }) =>
  typeof value === 'string' && /^[\x00-\x7f]*$/.test(value) ? normalizeEmail(value) : value);

// Serialize registration and sharing writes for the same normalized email.
export async function lockSharingEmail(tx: Prisma.TransactionClient, email: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'sharing-email:' + email}, 0))`;
}
