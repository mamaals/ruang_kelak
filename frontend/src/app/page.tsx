import Link from 'next/link';
import { PolaroidCollage } from '@/components/polaroid-collage';
import { PublicHeader } from '@/components/public-header';

export default function Home() {
  return (
    <div className="landing">
      <PublicHeader />
      <main className="landing-hero public-width">
        <section className="min-w-0">
          <h1>Write today, reopen the moment someday.</h1>
          <p>A warm place to preserve stories, voices, and moments for the future.</p>
          <div className="landing-actions">
            <Link href="/register" className="button">Create your own story</Link>
            <span>or</span>
            <Link href="/register" className="outline">Create together</Link>
          </div>
        </section>
        <PolaroidCollage variant="landing" />
      </main>
    </div>
  );
}
