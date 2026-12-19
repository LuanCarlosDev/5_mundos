import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { StorageService } from '../../infra/storage/storage.service';

export interface HealthCheckResult {
  status: 'ok' | 'degraded';
  timestamp: string;
  uptimeSeconds: number;
  services: {
    database: { status: 'up' | 'down'; latencyMs: number; error?: string };
    redis: { status: 'up' | 'down' | 'disabled'; latencyMs?: number; error?: string };
    storage: { status: 'up' | 'down' | 'disabled'; latencyMs?: number; error?: string };
  };
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  async check(): Promise<HealthCheckResult> {
    const [db, redis, storage] = await Promise.all([
      this.prisma.isHealthy(),
      this.redis.isHealthy(),
      this.storage.isHealthy(),
    ]);

    const dbStatus = db.ok ? 'up' : 'down';
    const isDegraded =
      dbStatus === 'down' || redis.status === 'down' || storage.status === 'down';

    return {
      status: isDegraded ? 'degraded' : 'ok',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      services: {
        database: {
          status: dbStatus,
          latencyMs: db.latencyMs,
          ...(db.error ? { error: db.error } : {}),
        },
        redis,
        storage,
      },
    };
  }
}
