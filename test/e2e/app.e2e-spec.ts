import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ActivityAction, ProjectRole, WorldType } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { setupSwagger } from '../../src/config/swagger.config';
import { PrismaService } from '../../src/infra/prisma/prisma.service';

describe('5 Mundos API (E2E)', () => {
  let app: NestFastifyApplication;
  let jwtService: JwtService;

  const ownerId = '11111111-1111-4111-8111-111111111111';
  const playerId = '22222222-2222-4222-8222-222222222222';
  const projectId = '33333333-3333-4333-8333-333333333333';
  const worldId = '44444444-4444-4444-8444-444444444444';
  const foreignWorldId = '55555555-5555-4555-8555-555555555555';

  let ownerToken: string;
  let playerToken: string;

  const prismaMock = {
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
    isHealthy: jest.fn().mockResolvedValue({ ok: true, latencyMs: 4 }),
    user: {
      findFirst: jest.fn(async ({ where }: { where: { id?: string } }) => {
        if (where.id === ownerId) {
          return {
            id: ownerId,
            email: 'owner@5mundos.local',
            name: 'Arqui-Cronista',
            cursorColor: '#D97706',
            emailVerifiedAt: new Date(),
          };
        }
        if (where.id === playerId) {
          return {
            id: playerId,
            email: 'player@5mundos.local',
            name: 'Jogador',
            cursorColor: '#3B82F6',
            emailVerifiedAt: new Date(),
          };
        }
        return null;
      }),
    },
    projectMember: {
      findUnique: jest.fn(
        async ({ where }: { where: { projectId_userId: { projectId: string; userId: string } } }) => {
          const { projectId: pid, userId: uid } = where.projectId_userId;
          if (pid !== projectId) return null;
          if (uid === ownerId) {
            return { role: ProjectRole.OWNER, project: { deletedAt: null } };
          }
          if (uid === playerId) {
            return { role: ProjectRole.PLAYER, project: { deletedAt: null } };
          }
          return null;
        },
      ),
    },
    world: {
      findFirst: jest.fn(async ({ where }: { where: { id: string; projectId: string } }) => {
        if (where.id === worldId && where.projectId === projectId) {
          return { id: worldId, projectId, type: WorldType.PLANET, name: 'Aethelgard' };
        }
        return null;
      }),
    },
    activityLog: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: '66666666-6666-4666-8666-666666666666',
          projectId,
          worldId,
          actorId: ownerId,
          action: ActivityAction.CREATE,
          targetType: 'DOCUMENT',
          targetId: '77777777-7777-4777-8777-777777777777',
          targetTitle: 'Crônica da Primeira Era',
          diff: null,
          createdAt: new Date('2026-12-19T19:00:00.000Z'),
          actor: { id: ownerId, name: 'Arqui-Cronista', email: 'owner@5mundos.local' },
          world: { id: worldId, name: 'Aethelgard', type: WorldType.PLANET },
        },
      ]),
    },
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://localhost:5432/test';
    process.env.REDIS_ENABLED = 'false';
    process.env.STORAGE_ENABLED = 'false';
    process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-minimum-32-characters-long';
    process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret-minimum-32-characters-long';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    setupSwagger(app, 'api/v1');

    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    jwtService = app.get(JwtService);
    ownerToken = await jwtService.signAsync(
      { sub: ownerId, email: 'owner@5mundos.local', type: 'access' },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: 900 },
    );
    playerToken = await jwtService.signAsync(
      { sub: playerId, email: 'player@5mundos.local', type: 'access' },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: 900 },
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /api/v1/health deve responder 200 sem autenticação', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.services.database.status).toBe('up');
  });

  it('GET /api/v1/users/me sem token deve retornar 401 Unauthorized', async () => {
    await request(app.getHttpServer()).get('/api/v1/users/me').expect(401);
  });

  it('POST /api/v1/auth/register deve rejeitar campos desconhecidos com 400 (forbidNonWhitelisted)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'novo@5mundos.local',
        password: 'Password@123',
        name: 'Novo',
        campoInjetado: true,
      })
      .expect(400);
  });

  it('Isolamento de mundo: acesso a worldId de outro projeto deve retornar 404', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}/worlds/${foreignWorldId}/timeline/eras`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);
  });

  it('Autorização: PLAYER não pode criar Era na timeline (403 Forbidden)', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/projects/${projectId}/worlds/${worldId}/timeline/eras`)
      .set('Authorization', `Bearer ${playerToken}`)
      .send({ name: 'Era Não Autorizada', startYear: 0 })
      .expect(403);
  });

  it('GET /api/v1/projects/:id/activity/report deve retornar relatório legível de auditoria', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}/activity/report`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(res.body.format).toBe('json');
    expect(res.body.total).toBe(1);
    expect(res.body.entries[0]).toMatchObject({
      quem: { id: ownerId, nome: 'Arqui-Cronista', email: 'owner@5mundos.local' },
      acao: 'CREATE',
      alvo: { tipo: 'DOCUMENT', titulo: 'Crônica da Primeira Era' },
    });
    expect(res.body.entries[0].oQueFez).toContain('Criou DOCUMENT');
  });

  it('GET /api/v1/docs-json deve expor especificação OpenAPI 3.0 válida', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/docs-json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(res.body.info.title).toContain('5 Mundos');
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(30);
  });
});
