import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from '../auth/auth.dto';
import { CreateCapsuleDto, ListCapsulesQuery, RenameCapsuleDto } from './capsules.dto';

const errors = async (cls: new () => object, plain: object) => (await validate(plainToInstance(cls, plain))).map(e => e.property);

describe('code-point length validation', () => {
  const email = 'a@example.test';
  it('counts astral characters as one for passwords', async () => {
    expect(await errors(LoginDto, { email, password: '😀'.repeat(8) })).toEqual([]);
    expect(await errors(LoginDto, { email, password: '😀'.repeat(7) })).toEqual(['password']);
    expect(await errors(LoginDto, { email, password: '😀'.repeat(128) })).toEqual([]);
    expect(await errors(LoginDto, { email, password: '😀'.repeat(129) })).toEqual(['password']);
    expect(await errors(LoginDto, { email, password: 12345678 })).toEqual(['password']);
  });

  it('trims capsule titles and applies 1..120 code points', async () => {
    expect(await errors(CreateCapsuleDto, { title: '  Kenangan  ' })).toEqual([]);
    expect(plainToInstance(CreateCapsuleDto, { title: '  Kenangan  ' }).title).toBe('Kenangan');
    expect(await errors(CreateCapsuleDto, { title: '😀'.repeat(120) })).toEqual([]);
    for (const title of ['', '   ', '😀'.repeat(121), 'a\0b', 5]) expect(await errors(CreateCapsuleDto, { title })).toEqual(['title']);
  });
  it('rejects invisible format characters before trimming titles', async () => {
    for (const dto of [CreateCapsuleDto, RenameCapsuleDto]) {
      for (const title of [' \u200b \t', 'Ke\u200bnangan', '\ufeffKenangan', 'Kenangan\ufeff', 'a\u202eb',
        '\u200d', '  \u200c\u200d  ']) {
        expect(await errors(dto, { title })).toEqual(['title']);
      }
    }
  });
});

it('accepts joiners in compound emoji and written words', async () => {
  for (const dto of [CreateCapsuleDto, RenameCapsuleDto]) {
    for (const title of ['Keluarga 👨‍👩‍👧', '👩‍💻', 'می‌خواهم']) {
      expect(await errors(dto, { title })).toEqual([]);
    }
  }
});

describe('ListCapsulesQuery', () => {
  it('applies defaults and converts numbers', async () => {
    const q = plainToInstance(ListCapsulesQuery, { page: '2', limit: '50' });
    expect(await validate(q)).toEqual([]);
    expect(q).toMatchObject({ scope: 'all', sort: 'updatedAt:desc', page: 2, limit: 50 });
    expect(plainToInstance(ListCapsulesQuery, {})).toMatchObject({ page: 1, limit: 12 });
  });

  it('rejects out-of-range or unknown values', async () => {
    for (const bad of [{ page: '0' }, { page: '1.5' }, { page: 'x' }, { page: '' }, { limit: '51' }, { limit: '0' }, { scope: 'team' },
      { status: 'OPEN' }, { sort: 'title;drop' }, { search: 'a'.repeat(121) }, { search: 'a\0' }, { scope: ['all', 'owned'] }])
      expect((await errors(ListCapsulesQuery, bad)).length).toBeGreaterThan(0);
  });
});
