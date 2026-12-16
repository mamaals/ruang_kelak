import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Config } from '../../common/config/env';
import { MediaStorageService } from './media-storage.service';

let scratch: string;
let root: string;
let storage: MediaStorageService;
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'ruang-kelak-storage-unit-'));
  root = join(scratch, 'private');
  storage = new MediaStorageService({ mediaStorageDir: root } as Config);
});
afterEach(async () => { await rm(scratch, { recursive: true, force: true }); });

it('stores verified keys inside private storage, opens them, and removes them idempotently', async () => {
  const stage = await storage.createStagingPath();
  const bytes = Buffer.from('fixture bytes');
  await writeFile(stage, bytes);
  expect(await storage.readStagedHead(stage)).toEqual(bytes);
  const key = 'ab/' + randomUUID() + '.jpg';
  await storage.promote(stage, key);
  await storage.discardStaged(stage);
  const file = await storage.openMedia(key);
  try { expect(await file.readFile()).toEqual(bytes); }
  finally { await file.close(); }
  await storage.remove(key);
  await storage.remove(key);
  await expect(storage.openMedia(key)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('rejects paths outside its key format and refuses to open files through directory links', async () => {
  const leaf = randomUUID() + '.jpg';
  for (const key of ['../' + leaf, 'aa/../' + leaf, 'aa\\' + leaf, '/aa/' + leaf, 'aa/file.jpg'])
    expect(() => storage.resolveSafe(key)).toThrow('Invalid media storage key');
  await storage.createStagingPath();
  const outside = join(scratch, 'outside');
  await mkdir(outside);
  await writeFile(join(outside, leaf), 'outside fixture');
  await symlink(outside, join(root, 'aa'), process.platform === 'win32' ? 'junction' : 'dir');
  await expect(storage.openMedia('aa/' + leaf)).rejects.toThrow('Invalid media directory');
  await expect(storage.remove('aa/' + leaf)).rejects.toThrow('Invalid media directory');
});
