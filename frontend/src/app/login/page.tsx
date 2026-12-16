import { AuthForm } from '@/components/auth-form';
import { AuthSplitLayout } from '@/components/auth-split-layout';

export const metadata = { title: 'Login' };

export default async function Login({ searchParams }: { searchParams: Promise<{ registered?: string }> }) {
  const params = await searchParams;
  return <AuthSplitLayout variant="login"><AuthForm registered={params.registered === '1'} /></AuthSplitLayout>;
}
