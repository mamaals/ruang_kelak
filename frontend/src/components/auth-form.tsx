'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { errorMessage, request } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { PasswordField } from './password-field';

export function AuthForm({ register = false, registered = false }: { register?: boolean; registered?: boolean }) {
  const { login, status } = useAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === 'authenticated') router.replace('/workspace');
  }, [router, status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    const name = String(data.get('name') ?? '').trim();
    setError('');
    if (register) {
      if (!name) return setError('Please enter your full name.');
      if ([...password].length < 8 || [...password].length > 128 || !/\S/.test(password))
        return setError('Use a password of 8-128 characters that is not only spaces.');
      if (password !== data.get('confirmPassword')) return setError('Password confirmation does not match.');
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

  if (status === 'authenticated') return <p role="status">Opening your workspace…</p>;
  const action = register ? 'Create account' : 'Sign in';
  const pendingAction = register ? 'Creating account…' : 'Signing in…';
  return (
    <>
      {registered && <p role="status" className="notice">Account created. Please sign in.</p>}
      <form className="auth-form" onSubmit={submit}>
        {register && <label>Full name<input name="name" placeholder="Your name" autoComplete="name" required maxLength={120} /></label>}
        <label>Email address<input name="email" type="email" placeholder="you@example.com" autoComplete="email" required maxLength={254} /></label>
        <PasswordField name="password" label="Password" required placeholder={register ? 'Create a password' : 'Enter your password'}
          autoComplete={register ? 'new-password' : 'current-password'} />
        {register && <PasswordField name="confirmPassword" label="Confirm password" required placeholder="Repeat your password" autoComplete="new-password" />}
        {error && <p role="alert" className="error">{error}</p>}
        <button className="button" type="submit" disabled={busy}>{busy ? pendingAction : action}</button>
      </form>
      <p className="auth-alternate">{register ? 'Already have an account?' : 'New to Ruang Kelak?'}{' '}
        <Link href={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link>
      </p>
    </>
  );
}
