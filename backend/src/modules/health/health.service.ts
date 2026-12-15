import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';

@Injectable()
export class HealthService {
  constructor(private readonly db: PrismaService) {}
  async check() {
    try { await this.db.$queryRaw`SELECT 1`; }
    catch { throw new ServiceUnavailableException(); }
    return { status: 'ok', db: 'up', timestamp: new Date().toISOString() };
  }
}
