import { BadRequestException, ConflictException } from '@nestjs/common';
import { FileCategory, ProjectRole, TilesStatus, Visibility, WorldType } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import { MapTilesService } from './map-tiles.service';
import { MapsService } from './maps.service';

describe('MapsService', () => {
  let service: MapsService;
  let prisma: {
    file: { findFirst: jest.Mock };
    mapMarker: { findFirst: jest.Mock };
    worldMap: { create: jest.Mock; findFirst: jest.Mock; updateMany: jest.Mock };
  };
  let mapTilesService: { enqueueProcessing: jest.Mock };
  let storage: { getSignedDownloadUrl: jest.Mock };

  const ctx: WorldAccessContext = {
    projectId: 'proj-1',
    worldId: 'world-1',
    worldType: WorldType.PLANET,
    userId: 'user-editor',
    role: ProjectRole.EDITOR,
  };

  beforeEach(() => {
    prisma = {
      file: { findFirst: jest.fn() },
      mapMarker: { findFirst: jest.fn() },
      worldMap: { create: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    };
    mapTilesService = { enqueueProcessing: jest.fn().mockResolvedValue(undefined) };
    storage = {
      getSignedDownloadUrl: jest.fn().mockResolvedValue('https://minio.local/signed-url'),
    };
    const accessControl = new AccessControlService(prisma as unknown as PrismaService);

    service = new MapsService(
      prisma as unknown as PrismaService,
      accessControl,
      storage as unknown as StorageService,
      mapTilesService as unknown as MapTilesService,
    );
  });

  it('deve criar mapa, criar camada padrão e enfileirar geração de tiles', async () => {
    prisma.file.findFirst.mockResolvedValue({
      id: 'file-1',
      worldId: 'world-1',
      category: FileCategory.MAP_IMAGE,
      storageKey: 'projects/proj-1/worlds/world-1/map_image/1.png',
      width: 4096,
      height: 2048,
    });
    prisma.worldMap.create.mockResolvedValue({
      id: 'map-1',
      worldId: 'world-1',
      name: 'Continente Norte',
      tilesStatus: TilesStatus.PENDING,
      layers: [{ id: 'layer-1', name: 'Geral' }],
    });

    const created = await service.createMap(ctx, {
      name: 'Continente Norte',
      imageFileId: 'file-1',
      maxZoom: 4,
    });

    expect(created.id).toBe('map-1');
    expect(created.imageUrl).toBe('https://minio.local/signed-url');
    expect(mapTilesService.enqueueProcessing).toHaveBeenCalledWith(
      expect.objectContaining({
        mapId: 'map-1',
        worldId: 'world-1',
        maxZoom: 4,
      }),
    );
  });

  it('deve bloquear criação de mapa usando arquivo de outro mundo', async () => {
    prisma.file.findFirst.mockResolvedValue({
      id: 'file-outro',
      worldId: 'world-outro',
      category: FileCategory.MAP_IMAGE,
    });

    await expect(
      service.createMap(ctx, { name: 'Mapa Vazado', imageFileId: 'file-outro' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve retornar 409 Conflict quando version estiver desatualizada no updateMap', async () => {
    prisma.worldMap.findFirst
      .mockResolvedValueOnce({
        id: 'map-1',
        worldId: 'world-1',
        minZoom: 0,
        maxZoom: 4,
        visibility: Visibility.TEAM,
        createdById: 'user-editor',
        version: 2,
      })
      .mockResolvedValueOnce({ id: 'map-1', version: 2 });
    prisma.worldMap.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.updateMap(ctx, 'map-1', { version: 1, name: 'Desatualizado' }),
    ).rejects.toThrow(ConflictException);
  });
});
