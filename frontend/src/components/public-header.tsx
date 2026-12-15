import Link from 'next/link';

export function Wordmark() {
  return <Link href="/" className="wordmark" aria-label="Ruang Kelak, beranda">ruang kelak.</Link>;
}

export function PublicHeader() {
  return <header className="mast"><Wordmark /><nav aria-label="Akun">
    <Link href="/login">Masuk</Link><Link href="/register" className="outline">Daftar</Link>
  </nav></header>;
}
