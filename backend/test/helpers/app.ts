import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configure } from '../../src/bootstrap';
import { PrismaService } from '../../src/common/prisma.service';
import { testDatabaseUrl } from '../test-database';

export async function createTestApp() {
  const db = new PrismaService({ datasources: { db: { url: testDatabaseUrl().href } } });
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaService).useValue(db).compile();
  const app = module.createNestApplication();
  configure(app);
  await app.init();
  return { app, db };
}
export async function resetDatabase(db: PrismaService) {
  await db.$transaction(async tx => {
    const [row] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    if (row.name !== 'ruang_kelak_test') throw new Error('Refusing to reset non-test database');
    await tx.$executeRaw`TRUNCATE TABLE "notifications", "activity_logs", "approvals", "unlock_conditions", "unlock_policies", "document_states", "invitations", "capsule_recipients", "capsule_members", "memory_blocks", "media_assets", "capsules", "refresh_tokens", "users" RESTART IDENTITY CASCADE`;
  });
}

export const fixture = { name: 'Pembaca', email: 'reader@example.test', password: 'kata sandi uji' };
export const api = (app: INestApplication) => request(app.getHttpServer());
export const root = '/api/v1';
export const endpoint = (action: string) => root + '/auth/' + action;
export const authHeader = (token: string) => ({ Authorization: 'Bearer ' + token });
export const csrf = { 'X-Requested-With': 'ruang-kelak', Origin: 'http://localhost:3000' };

export function createTestUser(app: INestApplication) {
  return api(app).post(endpoint('register')).send(fixture).expect(201);
}
export function loginAndGetTokens(app: INestApplication, email = fixture.email) {
  return api(app).post(endpoint('login')).send({ email, password: fixture.password }).expect(200);
}
export function cookieOf(response: request.Response) {
  return (response.get('Set-Cookie') as string[])[0].split(';')[0];
}
