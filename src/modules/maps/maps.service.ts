import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { FileCategory, TilesStatus, Visibility } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { throwVersionConflict } from '../../common/utils/optimistic-lock.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import { CreateLayerDto } from './dto/create-layer.dto';
import { CreateMapDto } from './dto/create-map.dto';
import { UpdateLayerDto } from './dto/update-layer.dto';
import { UpdateMapDto } from './dto/update-map.dto';
import { MapTilesService } from './map-tiles.service';

@Injectable()
export class MapsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly storage: StorageService,
    private readonly mapTilesService: MapTilesService,
  ) {}

  async listMaps(ctx: WorldAccessContext, parentMarkerId?: string) {
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);

    const maps = await this.prisma.worldMap.findMany({
      where: {
        worldId: ctx.worldId,
        deletedAt: null,
        ...visibilityWhere,
        ...(parentMarkerId === 'root'
          ? { parentMarkerId: null }
          : parentMarkerId
            ? { parentMarkerId }
            : {}),
      },
      include: {
        imageFile: { select: { id: true, storageKey: true, mimeType: true, width: true, height: true } },
        thumbnailFile: { select: { id: true, storageKey: true } },
        _count: { select: { markers: true, layers: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return Promise.all(
      maps.map(async (m) => ({
        ...m,
        imageUrl: await this.storage.getSignedDownloadUrl(m.imageFile.storageKey),
        thumbnailUrl: m.thumbnailFile
          ? await this.storage.getSignedDownloadUrl(m.thumbnailFile.storageKey)
          : null,
      })),
    );
  }

  async getMap(ctx: WorldAccessContext, mapId: string) {
    const map = await this.prisma.worldMap.findFirst({
      where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
      include: {
        imageFile: { select: { id: true, storageKey: true, mimeType: true, width: true, height: true } },
        thumbnailFile: { select: { id: true, storageKey: true } },
        parentMarker: { select: { id: true, label: true, mapId: true } },
        layers: {
          where: { deletedAt: null },
          orderBy: { sortOrder: 'asc' },
        },
        _count: { select: { markers: true } },
      },
    });

    if (!map) {
      throw new NotFoundException('Mapa não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, map);

    const visibleLayers = map.layers.filter((l) => this.accessControl.canReadItem(ctx, l));

    return {
      ...map,
      layers: visibleLayers,
      imageUrl: await this.storage.getSignedDownloadUrl(map.imageFile.storageKey),
      thumbnailUrl: map.thumbnailFile
        ? await this.storage.getSignedDownloadUrl(map.thumbnailFile.storageKey)
        : null,
    };
  }

  async createMap(ctx: WorldAccessContext, dto: CreateMapDto) {
    const file = await this.prisma.file.findFirst({
      where: {
        id: dto.imageFileId,
        category: FileCategory.MAP_IMAGE,
        deletedAt: null,
      },
    });
    if (!file) {
      throw new BadRequestException('Arquivo de imagem do mapa (MAP_IMAGE) não encontrado.');
    }
    if (file.worldId && file.worldId !== ctx.worldId) {
      throw new BadRequestException('O arquivo de imagem pertence a outro mundo.');
    }

    if (dto.parentMarkerId) {
      await this.validateParentMarker(ctx.worldId, dto.parentMarkerId);
    }

    const minZoom = dto.minZoom ?? 0;
    const maxZoom = dto.maxZoom ?? 4;
    if (minZoom > maxZoom) {
      throw new BadRequestException('minZoom não pode ser maior que maxZoom.');
    }

    const created = await this.prisma.worldMap.create({
      data: {
        worldId: ctx.worldId,
        parentMarkerId: dto.parentMarkerId ?? null,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        imageFileId: file.id,
        width: file.width ?? 1024,
        height: file.height ?? 1024,
        tilesStatus: TilesStatus.PENDING,
        minZoom,
        maxZoom,
        defaultZoom: dto.defaultZoom ?? Math.min(1, maxZoom),
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
        layers: {
          create: {
            name: 'Geral',
            description: 'Camada padrão do mapa',
            color: '#3B82F6',
            isDefaultVisible: true,
            sortOrder: 0,
            visibility: dto.visibility ?? Visibility.TEAM,
            createdById: ctx.userId,
          },
        },
      },
      include: {
        layers: true,
      },
    });

    await this.mapTilesService.enqueueProcessing({
      mapId: created.id,
      projectId: ctx.projectId,
      worldId: ctx.worldId,
      imageStorageKey: file.storageKey,
      uploadedById: ctx.userId,
      maxZoom,
    });

    return {
      ...created,
      imageUrl: await this.storage.getSignedDownloadUrl(file.storageKey),
    };
  }

  async updateMap(ctx: WorldAccessContext, mapId: string, dto: UpdateMapDto) {
    const existing = await this.prisma.worldMap.findFirst({
      where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Mapa não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    if (dto.parentMarkerId !== undefined && dto.parentMarkerId !== null) {
      await this.validateParentMarker(ctx.worldId, dto.parentMarkerId, mapId);
    }

    const nextMin = dto.minZoom ?? existing.minZoom;
    const nextMax = dto.maxZoom ?? existing.maxZoom;
    if (nextMin > nextMax) {
      throw new BadRequestException('minZoom não pode ser maior que maxZoom.');
    }

    const updated = await this.prisma.worldMap.updateMany({
      where: {
        id: mapId,
        worldId: ctx.worldId,
        version: dto.version,
        deletedAt: null,
      },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.parentMarkerId !== undefined ? { parentMarkerId: dto.parentMarkerId } : {}),
        ...(dto.minZoom !== undefined ? { minZoom: dto.minZoom } : {}),
        ...(dto.maxZoom !== undefined ? { maxZoom: dto.maxZoom } : {}),
        ...(dto.defaultZoom !== undefined ? { defaultZoom: dto.defaultZoom } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.worldMap.findFirst({
        where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
      });
      throwVersionConflict('WorldMap', dto.version, current as unknown as Record<string, unknown>);
    }

    return this.getMap(ctx, mapId);
  }

  async deleteMap(ctx: WorldAccessContext, mapId: string): Promise<{ message: string }> {
    const existing = await this.prisma.worldMap.findFirst({
      where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Mapa não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.worldMap.update({
      where: { id: mapId },
      data: { deletedAt: new Date(), deletedById: ctx.userId },
    });

    return { message: 'Mapa movido para a lixeira.' };
  }

  // ============================================================================
  // CAMADAS DE MAPA (MAP LAYERS)
  // ============================================================================

  async listLayers(ctx: WorldAccessContext, mapId: string) {
    const map = await this.prisma.worldMap.findFirst({
      where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!map) {
      throw new NotFoundException('Mapa não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, map);

    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);
    return this.prisma.mapLayer.findMany({
      where: { mapId, deletedAt: null, ...visibilityWhere },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async createLayer(ctx: WorldAccessContext, mapId: string, dto: CreateLayerDto) {
    const map = await this.prisma.worldMap.findFirst({
      where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!map) {
      throw new NotFoundException('Mapa não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, map);

    return this.prisma.mapLayer.create({
      data: {
        mapId,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        color: dto.color ?? '#3B82F6',
        isDefaultVisible: dto.isDefaultVisible ?? true,
        sortOrder: dto.sortOrder ?? 0,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
      },
    });
  }

  async updateLayer(
    ctx: WorldAccessContext,
    mapId: string,
    layerId: string,
    dto: UpdateLayerDto,
  ) {
    const existing = await this.prisma.mapLayer.findFirst({
      where: { id: layerId, mapId, deletedAt: null, map: { worldId: ctx.worldId, deletedAt: null } },
    });
    if (!existing) {
      throw new NotFoundException('Camada não encontrada neste mapa.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    const updated = await this.prisma.mapLayer.updateMany({
      where: { id: layerId, mapId, version: dto.version, deletedAt: null },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
        ...(dto.isDefaultVisible !== undefined ? { isDefaultVisible: dto.isDefaultVisible } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.mapLayer.findFirst({
        where: { id: layerId, mapId, deletedAt: null },
      });
      throwVersionConflict('MapLayer', dto.version, current as unknown as Record<string, unknown>);
    }

    return this.prisma.mapLayer.findUniqueOrThrow({ where: { id: layerId } });
  }

  async deleteLayer(
    ctx: WorldAccessContext,
    mapId: string,
    layerId: string,
  ): Promise<{ message: string }> {
    const existing = await this.prisma.mapLayer.findFirst({
      where: { id: layerId, mapId, deletedAt: null, map: { worldId: ctx.worldId, deletedAt: null } },
    });
    if (!existing) {
      throw new NotFoundException('Camada não encontrada neste mapa.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.mapLayer.update({
      where: { id: layerId },
      data: { deletedAt: new Date() },
    });

    return { message: 'Camada removida.' };
  }

  private async validateParentMarker(
    worldId: string,
    parentMarkerId: string,
    currentMapId?: string,
  ): Promise<void> {
    const marker = await this.prisma.mapMarker.findFirst({
      where: { id: parentMarkerId, worldId, deletedAt: null },
      select: { id: true, mapId: true },
    });

    if (!marker) {
      throw new BadRequestException('parentMarkerId não encontrado neste mundo.');
    }

    if (currentMapId && marker.mapId === currentMapId) {
      throw new BadRequestException('Um mapa não pode ser filho de um marcador de si mesmo.');
    }
  }
}
