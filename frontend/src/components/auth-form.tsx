'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { errorMessage, request } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

export function AuthForm({ register = false, registered = false }: { register?: boolean; registered?: boolean }) {
  const { login } = useAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    const name = String(data.get('name') ?? '').trim();
    setError('');
    if (register) {
      if (!name) return setError('Isi nama Anda.');
      if ([...password].length < 8 || [...password].length > 128 || !/\S/.test(password))
        return setError('Gunakan kata sandi 8–128 karakter yang tidak hanya berisi spasi.');
      if (password !== data.get('confirmPassword')) return setError('Konfirmasi kata sandi belum cocok.');
    }
    setBusy(true);
    try {
      if (register) {
        await request('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) });
        router.replace('/login?registered=1');
      } else {
        await login(email, password);
        router.replace('/workspace');
      }
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return <>{registered && <p role="status" className="notice">Akun berhasil dibuat. Silakan masuk.</p>}
    <form onSubmit={submit}>
      {register && <label>Nama<input name="name" autoComplete="name" required maxLength={120} /></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Kata sandi<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required /></label>
      {register && <label>Konfirmasi kata sandi<input name="confirmPassword" type="password" autoComplete="new-password" required /></label>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="button" disabled={busy} type="submit">{busy ? 'Memproses…' : register ? 'Buat akun' : 'Masuk'} <span aria-hidden="true">→</span></button>
    </form><p className="alternate">{register ? 'Sudah punya akun?' : 'Belum punya akun?'}{' '}
      <Link href={register ? '/login' : '/register'}>{register ? 'Masuk' : 'Daftar'}</Link></p></>;
}
