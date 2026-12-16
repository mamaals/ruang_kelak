import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { CONFIG, Config } from '../../common/config/env';

const uuidV4 = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const storageKeyFormat = new RegExp('^[0-9a-f]{2}/' + uuidV4 + '\\.[a-z0-9]{2,5}$');
const stagingNameFormat = new RegExp('^' + uuidV4 + '\\.tmp$');

function inside(base: string, path: string) {
  const child = relative(base, path);
  return Boolean(child) && child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
}

export function isMissingFile(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

@Injectable()
export class MediaStorageService {
  private readonly root: string;
  private readonly staging: string;

  constructor(@Inject(CONFIG) config: Config) {
    this.root = resolve(config.mediaStorageDir);
    this.assertPrivateRoot(this.root);
    this.staging = resolve(this.root, '.staging');
  }

  resolveSafe(key: string) {
    const path = resolve(this.root, key);
    if (!storageKeyFormat.test(key) || !inside(this.root, path)) throw new Error('Invalid media storage key');
    return path;
  }

  async createStagingPath() {
    await this.checkDirectory(this.root, true);
    await this.checkDirectory(this.staging, true);
    return resolve(this.staging, randomUUID() + '.tmp');
  }

  async readStagedHead(path: string) {
    await this.checkStaging(path);
    await this.checkFile(path);
    const file = await open(path, 'r');
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(4096), 0, 4096, 0);
      return buffer.subarray(0, bytesRead);
    } finally { await file.close(); }
  }

  async promote(staged: string, key: string) {
    const path = this.resolveSafe(key);
    await this.checkStaging(staged);
    await this.checkFile(staged);
    await this.checkDirectory(dirname(path), true);
    await rename(staged, path);
  }

  async openMedia(key: string) {
    const path = this.resolveSafe(key);
    await this.checkDirectory(this.root);
    await this.checkDirectory(dirname(path));
    await this.checkFile(path);
    return open(path, 'r');
  }

  async remove(key: string) {
    const path = this.resolveSafe(key);
    await this.removeFile(path, dirname(path));
  }

  async discardStaged(path: string) {
    this.assertStagingPath(path);
    await this.removeFile(path, this.staging);
  }

  private async removeFile(path: string, directory: string) {
    try {
      await this.checkDirectory(this.root);
      await this.checkDirectory(directory);
      await this.checkFile(path);
      await unlink(path);
    } catch (error) {
      if (!isMissingFile(error)) throw error;
    }
  }

  private assertStagingPath(path: string) {
    if (relative(this.staging, dirname(path)) !== '' || !stagingNameFormat.test(basename(path)))
      throw new Error('Invalid media staging path');
  }

  private async checkStaging(path: string) {
    this.assertStagingPath(path);
    await this.checkDirectory(this.root);
    await this.checkDirectory(this.staging);
  }

  private async checkDirectory(path: string, create = false) {
    if (create) await mkdir(path, { recursive: true, mode: 0o700 });
    const stats = await lstat(path);
    if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error('Invalid media directory');
    const canonical = await realpath(path);
    if (path === this.root) {
      this.assertPrivateRoot(canonical);
      // Windows may expand an 8.3 alias in realpath; inspect ancestors for actual junctions or symlinks.
      for (let ancestor = dirname(path); ancestor !== dirname(ancestor); ancestor = dirname(ancestor)) {
        if ((await lstat(ancestor)).isSymbolicLink()) throw new Error('Invalid media directory');
      }
    } else {
      const expected = resolve(await realpath(this.root), relative(this.root, path));
      if (relative(expected, canonical) !== '') throw new Error('Invalid media directory');
    }
  }

  private assertPrivateRoot(path: string) {
    const publicRoot = resolve(__dirname, '../../../../frontend/public');
    if (relative(publicRoot, path) === '' || inside(publicRoot, path)) throw new Error('MEDIA_STORAGE_DIR must be outside public assets');
  }

  private async checkFile(path: string) {
    const stats = await lstat(path);
    if (!stats.isFile() || stats.isSymbolicLink()) throw new Error('Invalid media file');
  }
}
