import { AuthForm } from '@/components/auth-form';
import { AuthScreen } from '@/components/auth-screen';
export const metadata = { title: 'Daftar' };
export default function Register() { return <AuthScreen register><AuthForm register /></AuthScreen>; }
