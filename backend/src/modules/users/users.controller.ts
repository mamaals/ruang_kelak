import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthRequest, JwtAuthGuard } from '../auth/guards';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}
  @Get('me') @UseGuards(JwtAuthGuard)
  async me(@Req() req: AuthRequest) { return { user: await this.users.get(req.userId) }; }
}
