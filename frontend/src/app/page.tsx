import Image from 'next/image';
import Link from 'next/link';
import { PublicHeader } from '@/components/public-header';

export default function Home() {
  return <><PublicHeader /><main className="page">
    <section className="hero"><div className="intro">
      <p className="letter">Untuk segala hal yang belum waktunya disampaikan.</p>
      <h1>Simpan hari ini<br />untuk <em>kelak.</em></h1>
      <p className="lede">Ada cerita yang ingin kita temukan lagi. Simpan surat, potret, dan suara dalam satu kapsul waktu, lalu buka saat waktunya tiba.</p>
      <Link href="/register" className="button">Mulai menulis <span aria-hidden="true">↗</span></Link>
    </div><figure className="print hero-print"><Image src="/images/landing-memory.jpg" alt="Potret hangat sebuah kenangan bersama" width={840} height={750} sizes="(max-width: 760px) 90vw, 44vw" priority />
      <figcaption>Kenangan bersama</figcaption></figure></section>
    <section className="stories" aria-label="Cara menyimpan cerita">
      <article><h2>Untuk diri sendiri</h2><p>Tulis surat bagi dirimu di masa depan. Sisipkan hal kecil yang ingin tetap kamu ingat.</p><Link href="/register">Tulis cerita pribadi <span aria-hidden="true">↗</span></Link></article>
      <article><h2>Untuk kita bersama</h2><p>Kumpulkan potongan cerita dari orang-orang terdekat dalam satu kapsul yang sama.</p><Link href="/register">Mulai cerita bersama <span aria-hidden="true">↗</span></Link></article>
    </section></main></>;
}
