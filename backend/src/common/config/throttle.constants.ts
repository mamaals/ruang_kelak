import { positive } from './env';

const limit = (key: string, fallback: number) =>
  positive(process.env, key, process.env.NODE_ENV === 'test' ? 10000 : fallback);

function route(prefix: string, ttl: number, max: number) {
  return { ttl: positive(process.env, prefix + '_TTL_MS', ttl), limit: limit(prefix + '_LIMIT', max) };
}

export const throttle = {
  global: route('THROTTLE', 60000, 120),
  login: route('THROTTLE_LOGIN', 60000, 5),
  register: route('THROTTLE_REGISTER', 900000, 5),
  refresh: route('THROTTLE_REFRESH', 60000, 20),
  logout: route('THROTTLE_LOGOUT', 60000, 20),
  invite: route('THROTTLE_INVITE', 900000, 10),
  inviteRespond: route('THROTTLE_INVITE_RESPOND', 900000, 15),
  failed: { ttl: positive(process.env, 'LOGIN_FAIL_WINDOW_MS', 900000), limit: limit('LOGIN_FAIL_LIMIT', 10) },
};
