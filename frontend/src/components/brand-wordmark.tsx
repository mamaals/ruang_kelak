import Link from 'next/link';

export function BrandWordmark({ workspace = false }: { workspace?: boolean }) {
  return <Link href={workspace ? '/workspace' : '/'} className="wordmark" aria-label="Ruang Kelak">ruang kelak.</Link>;
}
