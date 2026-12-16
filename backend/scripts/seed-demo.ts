import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';
import { recordActivity } from '../src/modules/activity/activity.service';
import { createPasswordHasher } from '../src/modules/auth/password-hasher';
import { createInitialState } from '../src/modules/collaboration/yjs-document.service';

const password = 'RuangKelak-Demo-2026!';
const accounts = [
  { id: '73380000-0000-4000-8000-000000000001', email: 'owner@demo.ruangkelak.test', name: 'Demo Owner' },
  { id: '73380000-0000-4000-8000-000000000002', email: 'editor@demo.ruangkelak.test', name: 'Demo Editor' },
  { id: '73380000-0000-4000-8000-000000000003', email: 'recipient@demo.ruangkelak.test', name: 'Demo Recipient' },
] as const;

const capsules = [
  { id: '73380000-0000-4000-8000-000000000101', title: 'Demo: Letter to my future self', shared: false,
    opened: false, texts: ['Dear future me, remember the ordinary days.'] },
  { id: '73380000-0000-4000-8000-000000000102', title: 'Demo: A story we write together', shared: true,
    opened: false, texts: ['The day we decided to keep a record.', 'Add what you remember here.'] },
  { id: '73380000-0000-4000-8000-000000000103', title: 'Demo: The day we opened our letters', shared: true,
    opened: true, texts: ['We wrote these letters on the last day of term.', 'Today we finally read them together.'] },
] as const;

class SeedRefusal extends Error {}

export async function assertDemoSeedAllowed(mode: string | undefined, databaseName: () => Promise<string | undefined>) {
  if (mode === 'production') throw new SeedRefusal('Demo seed is disabled in production.');
  const database = await databaseName();
  if (!database || database === 'ruang_kelak_test') throw new SeedRefusal('Demo seed requires a non-test database.');
}

async function seedDemo(db: PrismaClient, mode: string | undefined) {
  await assertDemoSeedAllowed(mode, async () => {
    const [row] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    return row?.name;
  });

  const passwordHash = await (await createPasswordHasher()).hash(password);
  const [owner, editor, recipient] = accounts;
  const now = Date.now();
  const day = 86_400_000;
  const sealedAt = new Date(now - 2 * day);
  const unlockedAt = new Date(now - day);
  const futureOpening = new Date(now + 30 * day);

  return db.$transaction(async tx => {
    // Serialize seed runs. Existing demo edits and lifecycle transitions are preserved.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(733800)`;
    for (const account of accounts) {
      const user = await tx.user.upsert({ where: { id: account.id }, create: { ...account, passwordHash }, update: {} });
      if (user.email !== account.email) throw new SeedRefusal('A demo account identifier is already in use.');
    }

    const created: string[] = [];
    for (const item of capsules) {
      const existing = await tx.capsule.findUnique({ where: { id: item.id }, select: { ownerId: true } });
      if (existing) {
        if (existing.ownerId !== owner.id) throw new SeedRefusal('A demo capsule identifier is already in use.');
        continue;
      }
      await tx.capsule.create({ data: {
        id: item.id, title: item.title, ownerId: owner.id,
        status: item.opened ? 'UNLOCKED' : 'DRAFT',
        ...(item.opened ? { sealedAt, unlockedAt, createdAt: sealedAt } : {}),
      } });
      await recordActivity(tx, { capsuleId: item.id, actorId: owner.id, action: 'CAPSULE_CREATED' });

      if (item.shared) {
        await tx.capsuleMember.create({ data: { capsuleId: item.id, userId: editor.id } });
        await tx.capsuleRecipient.create({ data: {
          capsuleId: item.id, userId: recipient.id, recipientEmail: recipient.email, grantedById: owner.id,
        } });
        await tx.unlockPolicy.create({ data: { capsuleId: item.id, conditions: {
          create: { nodeType: 'TIME', sortOrder: 0, unlockAt: item.opened ? unlockedAt : futureOpening },
        } } });
      }

      for (const [position, textContent] of item.texts.entries()) {
        const { yjsState, stateVector } = createInitialState(textContent);
        const block = await tx.memoryBlock.create({ data: {
          capsuleId: item.id, creatorId: owner.id, type: 'TEXT', position, textContent,
          documentState: { create: { yjsState, stateVector } },
        } });
        await recordActivity(tx, { capsuleId: item.id, actorId: owner.id, action: 'BLOCK_CREATED',
          metadata: { blockId: block.id, blockType: block.type, newPosition: position } });
      }

      if (item.opened) {
        await recordActivity(tx, { capsuleId: item.id, actorId: owner.id, action: 'CAPSULE_SEALED',
          metadata: { statusFrom: 'DRAFT', statusTo: 'SEALED' } });
        await recordActivity(tx, { capsuleId: item.id, actorId: null, action: 'CAPSULE_UNLOCKED',
          metadata: { statusFrom: 'SEALED', statusTo: 'UNLOCKED' } });
      }
      created.push(item.title);
    }
    return created;
  });
}

async function main() {
  config({ quiet: true });
  const db = new PrismaClient();
  try {
    const created = await seedDemo(db, process.env.NODE_ENV);
    console.log(`Demo ready. Created ${created.length} capsule(s), kept ${capsules.length - created.length} existing.`);
    for (const account of accounts) console.log(account.email);
    console.log(`Local demo password: ${password}`);
  } finally { await db.$disconnect(); }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error instanceof SeedRefusal ? error.message : 'Demo seed failed. Check DATABASE_URL, migrations, and reserved demo identifiers.');
    process.exitCode = 1;
  });
}
