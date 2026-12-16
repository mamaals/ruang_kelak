import Link from 'next/link';
import type { ReactNode } from 'react';
import { BrandWordmark } from './brand-wordmark';
import { PolaroidCollage } from './polaroid-collage';

const copy = {
  login: {
    story: 'Some stories are worth waiting for.',
    heading: 'Welcome back.',
    subtitle: 'A little piece of your past is waiting for you.',
  },
  register: {
    story: 'A little piece of today. For someday.',
    heading: 'Begin your story.',
    subtitle: 'Create a space for the memories you want to keep.',
  },
};

export function AuthSplitLayout({ variant, children }: { variant: keyof typeof copy; children: ReactNode }) {
  const content = copy[variant];
  return (
    <main className="auth-split">
      <aside className="auth-showcase">
        <BrandWordmark />
        <div className="auth-story">
          <p className="eyebrow">A place for tomorrow</p>
          <h2>{content.story}</h2>
          <PolaroidCollage variant={variant} />
        </div>
        <p className="auth-caption">Preserve today. Rediscover it when the time comes.</p>
      </aside>
      <section className="auth-side">
        <Link href="/" className="back-link">← Back to home</Link>
        <div className="auth-panel">
          <h1>{content.heading}</h1>
          <p className="auth-subtitle">{content.subtitle}</p>
          {children}
        </div>
      </section>
    </main>
  );
}
