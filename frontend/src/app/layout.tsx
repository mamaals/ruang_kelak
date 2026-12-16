import type { Metadata } from 'next';
import { Cormorant_Garamond, DM_Sans, Lora } from 'next/font/google';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

const brand = Cormorant_Garamond({ subsets: ['latin'], weight: ['400', '500', '600'], style: ['normal', 'italic'], variable: '--font-brand' });
const prose = Lora({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-story' });
const ui = DM_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-ui' });
export const metadata: Metadata = { title: { default: 'Ruang Kelak', template: '%s · Ruang Kelak' },
  description: 'A warm place to preserve stories, voices, and moments for the future.' };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={[brand.variable, prose.variable, ui.variable].join(' ')}>
    <body><AuthProvider>{children}</AuthProvider></body></html>;
}
