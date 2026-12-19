import { BadRequestException } from '@nestjs/common';
import {
  EntityType,
  ProjectRole,
  RelationshipType,
  Visibility,
  WorldType,
} from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import { BacklinksService } from '../documents/backlinks.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { EntitiesService } from './entities.service';

describe('EntitiesService', () => {
  let service: EntitiesService;
  let prisma: {
    worldEntity: { findFirst: jest.Mock; findMany: jest.Mock; create: jest.Mock };
    entityRelationship: { findMany: jest.Mock; create: jest.Mock };
  };

  const ctx: WorldAccessContext = {
    projectId: 'proj-1',
    worldId: 'world-1',
    worldType: WorldType.PLANET,
    userId: 'user-editor',
    role: ProjectRole.EDITOR,
  };

  beforeEach(() => {
    prisma = {
      worldEntity: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      entityRelationship: {
        findMany: jest.fn(),
        create: jest.fn(),
      },
    };
    const accessControl = new AccessControlService(prisma as unknown as PrismaService);
    const backlinks = {
      syncContentLinks: jest.fn().mockResolvedValue(undefined),
      getBacklinks: jest.fn().mockResolvedValue([]),
    } as unknown as BacklinksService;
    const storage = {
      getSignedDownloadUrl: jest.fn().mockResolvedValue('https://minio.local/img'),
    } as unknown as StorageService;
    const realtime = {
      emitWorldEvent: jest.fn(),
    } as unknown as RealtimeGateway;

    service = new EntitiesService(
      prisma as unknown as PrismaService,
      accessControl,
      backlinks,
      storage,
      realtime,
    );
  });

  it('deve exigir customTypeName quando entityType = CUSTOM', async () => {
    await expect(
      service.createEntity(ctx, {
        entityType: EntityType.CUSTOM,
        name: 'Ordem Sem Tipo',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve rejeitar deathYear menor que birthYear', async () => {
    await expect(
      service.createEntity(ctx, {
        entityType: EntityType.CHARACTER,
        name: 'Viajante do Tempo',
        birthYear: 300,
        deathYear: 250,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve impedir autorrelacionamento de uma entidade consigo mesma', async () => {
    await expect(
      service.createRelationship(ctx, 'ent-1', {
        targetEntityId: 'ent-1',
        relationshipType: RelationshipType.ALLY,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve montar árvore genealógica filtrando arestas cujos nós não são visíveis', async () => {
    prisma.worldEntity.findFirst.mockResolvedValue({
      id: 'char-root',
      name: 'Rei Aldric',
      entityType: EntityType.CHARACTER,
      titles: ['Rei'],
      birthYear: 100,
      deathYear: 170,
      visibility: Visibility.REVEALED,
      createdById: 'user-editor',
    });

    prisma.entityRelationship.findMany.mockResolvedValue([
      {
        id: 'rel-1',
        sourceEntityId: 'char-root',
        targetEntityId: 'char-son',
        relationshipType: RelationshipType.PARENT,
        customLabel: null,
        isBidirectional: false,
      },
      {
        id: 'rel-secret',
        sourceEntityId: 'char-root',
        targetEntityId: 'char-secret-heir',
        relationshipType: RelationshipType.PARENT,
        customLabel: 'Herdeiro secreto',
        isBidirectional: false,
      },
    ]);

    // Apenas char-root e char-son são retornados como visíveis ao leitor
    prisma.worldEntity.findMany.mockResolvedValue([
      { id: 'char-root', name: 'Rei Aldric', entityType: EntityType.CHARACTER },
      { id: 'char-son', name: 'Príncipe Kael', entityType: EntityType.CHARACTER },
    ]);

    const graph = await service.getRelationshipGraph(
      { ...ctx, role: ProjectRole.PLAYER, userId: 'player-1' },
      'char-root',
      { depth: 1, familyOnly: true },
    );

    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].targetEntityId).toBe('char-son');
  });
});
