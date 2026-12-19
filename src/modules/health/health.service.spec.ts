import { HealthService } from './health.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { StorageService } from '../../infra/storage/storage.service';

describe('HealthService', () => {
  it('deve retornar status ok quando DB está up e serviços opcionais estão disabled', async () => {
    const prismaMock = {
      isHealthy: jest.fn().mockResolvedValue({ ok: true, latencyMs: 12 }),
    } as unknown as PrismaService;
    const redisMock = {
      isHealthy: jest.fn().mockResolvedValue({ status: 'disabled' }),
    } as unknown as RedisService;
    const storageMock = {
      isHealthy: jest.fn().mockResolvedValue({ status: 'disabled' }),
    } as unknown as StorageService;

    const service = new HealthService(prismaMock, redisMock, storageMock);
    const result = await service.check();

    expect(result.status).toBe('ok');
    expect(result.services.database.status).toBe('up');
    expect(result.services.redis.status).toBe('disabled');
    expect(result.services.storage.status).toBe('disabled');
  });

  it('deve retornar status degraded quando o banco está down', async () => {
    const prismaMock = {
      isHealthy: jest.fn().mockResolvedValue({ ok: false, latencyMs: 5, error: 'conn refused' }),
    } as unknown as PrismaService;
    const redisMock = {
      isHealthy: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 2 }),
    } as unknown as RedisService;
    const storageMock = {
      isHealthy: jest.fn().mockResolvedValue({ status: 'disabled' }),
    } as unknown as StorageService;

    const service = new HealthService(prismaMock, redisMock, storageMock);
    const result = await service.check();

    expect(result.status).toBe('degraded');
    expect(result.services.database.status).toBe('down');
  });
});
