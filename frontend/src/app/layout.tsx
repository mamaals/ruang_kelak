import type { Metadata } from 'next';
import { Cormorant_Garamond, DM_Sans, Lora } from 'next/font/google';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

const brand = Cormorant_Garamond({ subsets: ['latin'], weight: ['500', '600'], variable: '--font-brand' });
const prose = Lora({ subsets: ['latin'], variable: '--font-story' });
const ui = DM_Sans({ subsets: ['latin'], variable: '--font-ui' });
export const metadata: Metadata = { title: { default: 'Ruang Kelak', template: '%s · Ruang Kelak' },
  description: 'Kapsul waktu untuk cerita pribadi dan kenangan bersama.' };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id" className={[brand.variable, prose.variable, ui.variable].join(' ')}>
    <body><AuthProvider>{children}</AuthProvider></body></html>;
}
