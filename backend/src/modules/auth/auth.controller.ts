import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { CONFIG, Config } from '../../common/config/env';
import { throttle } from '../../common/config/throttle.constants';
import { ApiError } from '../../common/errors';
import { LoginDto, RegisterDto } from './auth.dto';
import { AuthService } from './auth.service';
import { CsrfGuard } from './guards';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, @Inject(CONFIG) private readonly config: Config) {}

  @Post('register') @Throttle({ default: throttle.register })
  register(@Body() dto: RegisterDto) { return this.auth.register(dto); }

  private write(res: Response, value: string, until: number) {
    res.cookie(this.config.cookieName, value, { ...this.config.cookie,
      maxAge: Math.max(0, Math.floor((until - Date.now()) / 1000)) * 1000 });
  }

  @Post('login') @HttpCode(200) @Throttle({ default: throttle.login })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { refresh, body } = await this.auth.login(dto);
    this.write(res, refresh.raw, refresh.expiresAt.getTime());
    return body;
  }

  @Post('refresh') @HttpCode(200) @UseGuards(CsrfGuard) @Throttle({ default: throttle.refresh })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const { refresh, body } = await this.auth.refresh(req.cookies[this.config.cookieName]);
      this.write(res, refresh.raw, refresh.expiresAt.getTime());
      return body;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REFRESH_TOKEN_INVALID') this.write(res, '', 0);
      throw err;
    }
  }

  @Post('logout') @HttpCode(204) @UseGuards(CsrfGuard) @Throttle({ default: throttle.logout })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      await this.auth.logout(req.cookies[this.config.cookieName]);
    } finally {
      this.write(res, '', 0);
    }
  }
}
