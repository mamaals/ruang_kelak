import { AuthForm } from '@/components/auth-form';
import { AuthScreen } from '@/components/auth-screen';
export const metadata = { title: 'Masuk' };
export default async function Login({ searchParams }: { searchParams: Promise<{ registered?: string }> }) {
  return <AuthScreen><AuthForm registered={(await searchParams).registered === '1'} /></AuthScreen>;
}
