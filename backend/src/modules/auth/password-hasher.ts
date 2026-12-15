import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export abstract class PasswordHasher {
  abstract hash(password: string): Promise<string>;
  abstract verify(encoded: string, password: string): Promise<boolean>;
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => err ? reject(err) : resolve(key));
  });
}

export class ScryptPasswordHasher extends PasswordHasher {
  async hash(password: string) {
    const salt = randomBytes(16);
    const key = await derive(password, salt);
    return ['$scrypt', salt.toString('hex'), key.toString('hex')].join('$');
  }
  async verify(encoded: string, password: string) {
    const match = /^\$scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(encoded);
    return !!match && timingSafeEqual(Buffer.from(match[2], 'hex'), await derive(password, Buffer.from(match[1], 'hex')));
  }
}

export async function createPasswordHasher(): Promise<PasswordHasher> {
  // Only fall back when the native module cannot be loaded. Never downgrade a failed hash.
  const native = await import('@node-rs/argon2').catch(() => null);
  const fallback = new ScryptPasswordHasher();
  if (!native) return fallback;
  return {
    hash: password => native.hash(password, {
      algorithm: native.Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32,
    }),
    verify: (encoded, password) => encoded.startsWith('$scrypt$')
      ? fallback.verify(encoded, password) : native.verify(encoded, password),
  };
}
