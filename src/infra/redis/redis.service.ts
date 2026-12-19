import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { EnvConfig } from '../../config/env.schema';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private readonly enabled: boolean;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    this.enabled = this.configService.get('REDIS_ENABLED', { infer: true });
    if (this.enabled) {
      const redisUrl = this.configService.get('REDIS_URL', { infer: true });
      this.client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
      });
      this.client.on('error', (err) => {
        this.logger.warn(`Redis erro de conexão: ${err.message}`);
      });
    }
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled || !this.client) {
      this.logger.log('Redis desabilitado (REDIS_ENABLED=false). Rodando em modo local sem cache distribuído.');
      return;
    }
    try {
      await this.client.connect();
      this.logger.log('Conexão com Redis estabelecida.');
    } catch (err) {
      this.logger.warn(
        `Não foi possível conectar ao Redis na inicialização: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getClient(): Redis | null {
    return this.client;
  }

  async isHealthy(): Promise<{ status: 'up' | 'down' | 'disabled'; latencyMs?: number; error?: string }> {
    if (!this.enabled || !this.client) {
      return { status: 'disabled' };
    }
    const start = Date.now();
    try {
      const pong = await this.client.ping();
      return {
        status: pong === 'PONG' ? 'up' : 'down',
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        status: 'down',
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Redis error',
      };
    }
  }
}
