import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { AuthRequest, JwtAuthGuard } from '../auth/guards';
import { ActivityService } from './activity.service';

const PaginationNumber = () => Transform(({ value }) =>
  typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : value);

class ActivityQuery {
  @PaginationNumber()
  @IsInt()
  @Min(1)
  page = 1;

  @PaginationNumber()
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}

@Controller('capsules/:capsuleId/activity')
@UseGuards(JwtAuthGuard)
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Get()
  list(@Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Req() req: AuthRequest, @Query() query: ActivityQuery) {
    return this.activity.list(capsuleId, req.userId, query.page, query.limit);
  }
}
