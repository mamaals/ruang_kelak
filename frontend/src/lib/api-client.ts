export type User = { id: string; name: string; email: string; createdAt: string };
export type Session = { user: User; accessToken: string; expiresIn: number };
const base = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly field?: string) { super(code); }
}

export async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Expected API path');
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'ruang-kelak');
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const res = await fetch(base + path, { ...options, headers, credentials: 'include', cache: 'no-store' });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error?.code ?? 'UNAVAILABLE', body?.error?.details?.[0]?.field);
  }
  return res.status === 204 ? undefined as T : res.json();
}

export function errorMessage(err: unknown) {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'EMAIL_ALREADY_EXISTS': return 'Email ini sudah terdaftar. Silakan masuk.';
      case 'INVALID_CREDENTIALS': return 'Email atau kata sandi salah.';
      case 'RATE_LIMIT_EXCEEDED': return 'Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi.';
      case 'VALIDATION_ERROR':
        if (err.field === 'email') return 'Periksa kembali alamat email Anda.';
        if (err.field === 'password') return 'Gunakan kata sandi 8–128 karakter yang tidak hanya berisi spasi.';
        return 'Periksa kembali nama dan isian formulir Anda.';
    }
  }
  return 'Gagal menghubungi Ruang Kelak. Silakan coba lagi.';
}
