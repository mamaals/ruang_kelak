import Link from 'next/link';
import { BrandWordmark } from './brand-wordmark';

export function PublicHeader() {
  return (
    <header className="public-header">
      <div className="public-width public-header-inner">
        <BrandWordmark />
        <nav aria-label="Account" className="flex items-center gap-3">
          <Link href="/register" className="outline">Register</Link>
          <Link href="/login" className="button">Login</Link>
        </nav>
      </div>
    </header>
  );
}
