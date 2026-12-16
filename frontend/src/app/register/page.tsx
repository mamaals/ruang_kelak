import { AuthForm } from '@/components/auth-form';
import { AuthSplitLayout } from '@/components/auth-split-layout';

export const metadata = { title: 'Register' };

export default function Register() {
  return <AuthSplitLayout variant="register"><AuthForm register /></AuthSplitLayout>;
}
