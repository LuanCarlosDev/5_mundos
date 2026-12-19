import { BadRequestException } from '@nestjs/common';
import {
  MarkerKind,
  MarkerTargetType,
  ProjectRole,
  Visibility,
  WorldType,
} from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { MarkersService } from './markers.service';

describe('MarkersService', () => {
  let service: MarkersService;
  let prisma: {
    worldMap: { findFirst: jest.Mock };
    mapLayer: { findFirst: jest.Mock };
    mapMarker: { create: jest.Mock; findFirst: jest.Mock };
    mapMarkerLink: { findMany: jest.Mock };
    world: { findFirst: jest.Mock };
    worldEntity: { findFirst: jest.Mock };
  };
  let realtime: { emitWorldEvent: jest.Mock };

  const editorCtx: WorldAccessContext = {
    projectId: 'proj-1',
    worldId: 'world-1',
    worldType: WorldType.PLANET,
    userId: 'user-editor',
    role: ProjectRole.EDITOR,
  };

  beforeEach(() => {
    prisma = {
      worldMap: { findFirst: jest.fn() },
      mapLayer: { findFirst: jest.fn() },
      mapMarker: { create: jest.fn(), findFirst: jest.fn() },
      mapMarkerLink: { findMany: jest.fn() },
      world: { findFirst: jest.fn().mockResolvedValue({ id: 'world-universe' }) },
      worldEntity: { findFirst: jest.fn() },
    };
    realtime = { emitWorldEvent: jest.fn() };
    const accessControl = new AccessControlService(prisma as unknown as PrismaService);

    service = new MarkersService(
      prisma as unknown as PrismaService,
      accessControl,
      realtime as unknown as RealtimeGateway,
    );
  });

  it('deve rejeitar POLYGON com menos de 3 pontos', async () => {
    prisma.worldMap.findFirst.mockResolvedValue({
      id: 'map-1',
      worldId: 'world-1',
      visibility: Visibility.TEAM,
      createdById: 'user-editor',
    });

    await expect(
      service.createMarker(editorCtx, 'map-1', {
        kind: MarkerKind.POLYGON,
        label: 'Território Inválido',
        x: 50,
        y: 50,
        geometry: [
          { x: 10, y: 10 },
          { x: 20, y: 20 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve criar marcador com vínculos polimórficos válidos e emitir evento realtime', async () => {
    prisma.worldMap.findFirst.mockResolvedValue({
      id: 'map-1',
      worldId: 'world-1',
      visibility: Visibility.REVEALED,
      createdById: 'user-editor',
    });
    prisma.worldEntity.findFirst.mockResolvedValue({ id: 'entity-dragon-1' });
    prisma.mapMarker.create.mockResolvedValue({
      id: 'marker-1',
      mapId: 'map-1',
      worldId: 'world-1',
      label: 'Covil de Ignis',
      visibility: Visibility.REVEALED,
      createdById: 'user-editor',
      links: [
        { id: 'l1', targetType: MarkerTargetType.ENTITY, targetId: 'entity-dragon-1' },
        { id: 'l2', targetType: MarkerTargetType.FREE_TEXT, freeText: 'Caverna vulcânica' },
      ],
    });

    const created = await service.createMarker(editorCtx, 'map-1', {
      label: 'Covil de Ignis',
      x: 42.5,
      y: 61.0,
      visibility: Visibility.REVEALED,
      links: [
        { targetType: MarkerTargetType.ENTITY, targetId: 'entity-dragon-1' },
        { targetType: MarkerTargetType.FREE_TEXT, freeText: 'Caverna vulcânica' },
      ],
    });

    expect(created.id).toBe('marker-1');
    expect(realtime.emitWorldEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        worldId: 'world-1',
        eventName: 'marker:created',
        visibility: Visibility.REVEALED,
      }),
    );
  });

  it('deve filtrar marcadores TEAM na busca inversa para PLAYER', async () => {
    const playerCtx: WorldAccessContext = {
      ...editorCtx,
      userId: 'user-player',
      role: ProjectRole.PLAYER,
    };

    prisma.mapMarkerLink.findMany.mockResolvedValue([
      {
        id: 'l-public',
        label: 'Capital',
        marker: {
          id: 'm1',
          label: 'Val-Karoth',
          kind: MarkerKind.PIN,
          x: 50,
          y: 50,
          icon: 'castle',
          color: '#EF4444',
          visibility: Visibility.REVEALED,
          createdById: 'user-editor',
          layer: null,
          map: { id: 'map-1', name: 'Continente', visibility: Visibility.REVEALED, createdById: 'user-editor' },
        },
      },
      {
        id: 'l-secret',
        label: 'Base secreta',
        marker: {
          id: 'm2',
          label: 'Esconderijo',
          kind: MarkerKind.PIN,
          x: 10,
          y: 10,
          icon: 'skull',
          color: '#000000',
          visibility: Visibility.TEAM,
          createdById: 'user-editor',
          layer: null,
          map: { id: 'map-1', name: 'Continente', visibility: Visibility.REVEALED, createdById: 'user-editor' },
        },
      },
    ]);

    const appearances = await service.findAppearances(
      playerCtx,
      MarkerTargetType.ENTITY,
      'entity-1',
    );

    expect(appearances).toHaveLength(1);
    expect(appearances[0].marker.id).toBe('m1');
  });
});
