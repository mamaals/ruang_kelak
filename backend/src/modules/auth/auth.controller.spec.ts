import type { Request, Response } from 'express';
import { readConfig } from '../../common/config/env';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';

it('clears the configured refresh cookie even if the logout service fails', async () => {
  const config = readConfig({ JWT_ACCESS_SECRET: 'signing key sample for tests only', REFRESH_TOKEN_PEPPER: 'refresh pepper sample for tests only' });
  const failure = Object.assign(new Error('Transaction timed out'), { code: 'P2028' });
  const logout = jest.fn().mockRejectedValueOnce(failure);
  const controller = new AuthController({ logout } as unknown as AuthService, config);
  const request = { cookies: { rk_refresh: 'sample-refresh' } } as unknown as Request;
  const cookie = jest.fn();

  await expect(controller.logout(request, { cookie } as unknown as Response)).rejects.toBe(failure);
  expect(logout).toHaveBeenCalledWith('sample-refresh');
  expect(cookie).toHaveBeenCalledWith('rk_refresh', '', { ...config.cookie, maxAge: 0 });
});
