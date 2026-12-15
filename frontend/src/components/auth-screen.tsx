import Image from 'next/image';
import { PublicHeader } from './public-header';

export function AuthScreen({ register, children }: { register?: boolean; children: React.ReactNode }) {
  return <><PublicHeader /><main className="auth-grid page"><div className="auth-panel">
    <h1>{register ? 'Mulai sebuah cerita.' : 'Selamat datang kembali.'}</h1>
    <p className="lede">{register ? 'Buat akun untuk menyimpan kenangan pertamamu.' : 'Masuk untuk kembali ke ruang ceritamu.'}</p>
    {children}</div><figure className="print auth-print">
      <Image src={register ? '/images/register-assembly.jpg' : '/images/login-reflection.jpg'}
        alt={register ? 'Menyusun foto dan surat untuk disimpan' : 'Mengenang cerita lewat foto dan surat lama'}
        width={800} height={950} sizes="(max-width: 760px) 90vw, 40vw" priority />
    </figure></main></>;
}
