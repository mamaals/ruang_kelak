export type User = { id: string; name: string; email: string; createdAt: string };
export type Session = { user: User; accessToken: string; expiresIn: number };
const base = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly field?: string) { super(code); }
}

async function requestResponse(path: string, options: RequestInit = {}, token?: string) {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Expected API path');
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'ruang-kelak');
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const res = await fetch(base + path, { ...options, headers, credentials: 'include', cache: 'no-store' });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error?.code ?? 'UNAVAILABLE', body?.error?.details?.[0]?.field);
  }
  return res;
}

export async function request<T>(path: string, options?: RequestInit, token?: string): Promise<T> {
  const res = await requestResponse(path, options, token);
  return res.status === 204 ? undefined as T : res.json();
}

export async function requestBlob(path: string, options?: RequestInit, token?: string): Promise<Blob> {
  return (await requestResponse(path, options, token)).blob();
}

export function errorMessage(err: unknown) {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'EMAIL_ALREADY_EXISTS': return 'This email is already registered. Please sign in.';
      case 'INVALID_CREDENTIALS': return 'Invalid email or password.';
      case 'RATE_LIMIT_EXCEEDED': return 'Please wait a moment before trying again.';
      case 'VALIDATION_ERROR':
        if (err.field === 'email') return 'Check your email address.';
        if (err.field === 'password') return 'Use a password of 8–128 characters that is not only spaces.';
        return 'Check your name and the other form fields.';
    }
  }
  return 'Could not reach Ruang Kelak. Please try again.';
}
