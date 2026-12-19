import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  MarkerKind,
  MarkerTargetType,
  Prisma,
  Visibility,
  WorldType,
} from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { throwVersionConflict } from '../../common/utils/optimistic-lock.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { CreateMarkerDto, GeometryPointDto } from './dto/create-marker.dto';
import { MarkerLinkInputDto } from './dto/marker-link.dto';
import { QueryMarkersDto } from './dto/query-markers.dto';
import { UpdateMarkerDto } from './dto/update-marker.dto';

@Injectable()
export class MarkersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async listByMap(ctx: WorldAccessContext, mapId: string, query: QueryMarkersDto) {
    const map = await this.prisma.worldMap.findFirst({
      where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!map) {
      throw new NotFoundException('Mapa não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, map);

    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);
    const andConditions: Prisma.MapMarkerWhereInput[] = [
      { mapId, worldId: ctx.worldId, deletedAt: null },
      visibilityWhere,
    ];

    if (query.layerId) {
      andConditions.push({ layerId: query.layerId });
    }
    if (query.kind) {
      andConditions.push({ kind: query.kind });
    }
    if (query.zoom !== undefined) {
      andConditions.push({
        AND: [
          { OR: [{ minZoom: null }, { minZoom: { lte: query.zoom } }] },
          { OR: [{ maxZoom: null }, { maxZoom: { gte: query.zoom } }] },
        ],
      });
    }

    const markers = await this.prisma.mapMarker.findMany({
      where: { AND: andConditions },
      include: {
        layer: { select: { id: true, name: true, color: true } },
        links: { orderBy: { sortOrder: 'asc' } },
        childMaps: {
          where: { deletedAt: null },
          select: { id: true, name: true, visibility: true, createdById: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return markers.map((marker) => ({
      ...marker,
      childMaps: marker.childMaps.filter((cm) => this.accessControl.canReadItem(ctx, cm)),
    }));
  }

  async getMarker(ctx: WorldAccessContext, markerId: string) {
    const marker = await this.prisma.mapMarker.findFirst({
      where: { id: markerId, worldId: ctx.worldId, deletedAt: null },
      include: {
        map: { select: { id: true, name: true, visibility: true, createdById: true } },
        layer: { select: { id: true, name: true, color: true } },
        links: { orderBy: { sortOrder: 'asc' } },
        childMaps: {
          where: { deletedAt: null },
          select: { id: true, name: true, visibility: true, createdById: true },
        },
      },
    });

    if (!marker) {
      throw new NotFoundException('Marcador não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, marker.map);
    this.accessControl.assertCanReadItem(ctx, marker);

    return {
      ...marker,
      childMaps: marker.childMaps.filter((cm) => this.accessControl.canReadItem(ctx, cm)),
    };
  }

  async createMarker(ctx: WorldAccessContext, mapId: string, dto: CreateMarkerDto) {
    const map = await this.prisma.worldMap.findFirst({
      where: { id: mapId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!map) {
      throw new NotFoundException('Mapa não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, map);

    if (dto.layerId) {
      const layer = await this.prisma.mapLayer.findFirst({
        where: { id: dto.layerId, mapId, deletedAt: null },
        select: { id: true },
      });
      if (!layer) {
        throw new BadRequestException('layerId não pertence a este mapa.');
      }
    }

    const kind = dto.kind ?? MarkerKind.PIN;
    this.validateGeometry(kind, dto.geometry);
    this.validateZoomRange(dto.minZoom, dto.maxZoom);

    if (dto.links && dto.links.length > 0) {
      for (const link of dto.links) {
        await this.validateMarkerLink(ctx, link);
      }
    }

    const created = await this.prisma.mapMarker.create({
      data: {
        worldId: ctx.worldId,
        mapId,
        layerId: dto.layerId ?? null,
        kind,
        label: dto.label.trim(),
        description: dto.description?.trim() ?? null,
        x: dto.x,
        y: dto.y,
        geometry: dto.geometry
          ? (dto.geometry as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        icon: dto.icon?.trim() ?? null,
        color: dto.color ?? '#EF4444',
        strokeWidth: dto.strokeWidth ?? null,
        fillOpacity: dto.fillOpacity ?? null,
        minZoom: dto.minZoom ?? null,
        maxZoom: dto.maxZoom ?? null,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
        ...(dto.links?.length
          ? {
              links: {
                create: dto.links.map((l, idx) => ({
                  worldId: ctx.worldId,
                  targetType: l.targetType,
                  targetId: l.targetType === MarkerTargetType.FREE_TEXT ? null : (l.targetId ?? null),
                  freeText: l.targetType === MarkerTargetType.FREE_TEXT ? (l.freeText ?? null) : null,
                  label: l.label?.trim() ?? null,
                  sortOrder: l.sortOrder ?? idx,
                })),
              },
            }
          : {}),
      },
      include: {
        layer: { select: { id: true, name: true, color: true } },
        links: { orderBy: { sortOrder: 'asc' } },
      },
    });

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'marker:created',
      payload: { mapId, marker: created },
      visibility: created.visibility,
      createdById: created.createdById,
    });

    return created;
  }

  async updateMarker(ctx: WorldAccessContext, markerId: string, dto: UpdateMarkerDto) {
    const existing = await this.prisma.mapMarker.findFirst({
      where: { id: markerId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Marcador não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    if (dto.layerId !== undefined && dto.layerId !== null) {
      const layer = await this.prisma.mapLayer.findFirst({
        where: { id: dto.layerId, mapId: existing.mapId, deletedAt: null },
        select: { id: true },
      });
      if (!layer) {
        throw new BadRequestException('layerId não pertence ao mapa deste marcador.');
      }
    }

    const nextKind = dto.kind ?? existing.kind;
    const nextGeometry =
      dto.geometry !== undefined
        ? dto.geometry
        : (existing.geometry as GeometryPointDto[] | null);
    this.validateGeometry(nextKind, nextGeometry ?? undefined);

    const nextMinZoom = dto.minZoom !== undefined ? dto.minZoom : existing.minZoom;
    const nextMaxZoom = dto.maxZoom !== undefined ? dto.maxZoom : existing.maxZoom;
    this.validateZoomRange(nextMinZoom, nextMaxZoom);

    const updated = await this.prisma.mapMarker.updateMany({
      where: {
        id: markerId,
        worldId: ctx.worldId,
        version: dto.version,
        deletedAt: null,
      },
      data: {
        ...(dto.layerId !== undefined ? { layerId: dto.layerId } : {}),
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.x !== undefined ? { x: dto.x } : {}),
        ...(dto.y !== undefined ? { y: dto.y } : {}),
        ...(dto.geometry !== undefined
          ? {
              geometry: dto.geometry
                ? (dto.geometry as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
        ...(dto.icon !== undefined ? { icon: dto.icon } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
        ...(dto.strokeWidth !== undefined ? { strokeWidth: dto.strokeWidth } : {}),
        ...(dto.fillOpacity !== undefined ? { fillOpacity: dto.fillOpacity } : {}),
        ...(dto.minZoom !== undefined ? { minZoom: dto.minZoom } : {}),
        ...(dto.maxZoom !== undefined ? { maxZoom: dto.maxZoom } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.mapMarker.findFirst({
        where: { id: markerId, worldId: ctx.worldId, deletedAt: null },
      });
      throwVersionConflict('MapMarker', dto.version, current as unknown as Record<string, unknown>);
    }

    const fresh = await this.getMarker(ctx, markerId);

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'marker:updated',
      payload: { mapId: fresh.mapId, marker: fresh },
      visibility: fresh.visibility,
      createdById: fresh.createdById,
    });

    return fresh;
  }

  async deleteMarker(ctx: WorldAccessContext, markerId: string): Promise<{ message: string }> {
    const existing = await this.prisma.mapMarker.findFirst({
      where: { id: markerId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Marcador não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.mapMarker.update({
      where: { id: markerId },
      data: { deletedAt: new Date(), deletedById: ctx.userId },
    });

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'marker:deleted',
      payload: { mapId: existing.mapId, markerId: existing.id },
      visibility: existing.visibility,
      createdById: existing.createdById,
    });

    return { message: 'Marcador movido para a lixeira.' };
  }

  // ============================================================================
  // VÍNCULOS POLIMÓRFICOS (1 MARCADOR -> N ENTIDADES/DOCS/EVENTOS/MAPAS/TEXTO)
  // ============================================================================

  async addLink(ctx: WorldAccessContext, markerId: string, dto: MarkerLinkInputDto) {
    const marker = await this.prisma.mapMarker.findFirst({
      where: { id: markerId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!marker) {
      throw new NotFoundException('Marcador não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, marker);

    await this.validateMarkerLink(ctx, dto);

    const link = await this.prisma.mapMarkerLink.create({
      data: {
        worldId: ctx.worldId,
        markerId,
        targetType: dto.targetType,
        targetId: dto.targetType === MarkerTargetType.FREE_TEXT ? null : (dto.targetId ?? null),
        freeText: dto.targetType === MarkerTargetType.FREE_TEXT ? (dto.freeText ?? null) : null,
        label: dto.label?.trim() ?? null,
        sortOrder: dto.sortOrder ?? 0,
      },
    });

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'marker:link_added',
      payload: { mapId: marker.mapId, markerId, link },
      visibility: marker.visibility,
      createdById: marker.createdById,
    });

    return link;
  }

  async removeLink(
    ctx: WorldAccessContext,
    markerId: string,
    linkId: string,
  ): Promise<{ message: string }> {
    const marker = await this.prisma.mapMarker.findFirst({
      where: { id: markerId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!marker) {
      throw new NotFoundException('Marcador não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, marker);

    const deleted = await this.prisma.mapMarkerLink.deleteMany({
      where: { id: linkId, markerId, worldId: ctx.worldId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException('Vínculo não encontrado neste marcador.');
    }

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'marker:link_removed',
      payload: { mapId: marker.mapId, markerId, linkId },
      visibility: marker.visibility,
      createdById: marker.createdById,
    });

    return { message: 'Vínculo removido com sucesso.' };
  }

  /**
   * Caminho inverso: dado um personagem/entidade, documento, evento ou mapa,
   * lista todos os marcadores e mapas onde ele aparece no mundo.
   */
  async findAppearances(
    ctx: WorldAccessContext,
    targetType: MarkerTargetType,
    targetId: string,
  ) {
    if (targetType === MarkerTargetType.FREE_TEXT) {
      throw new BadRequestException('Busca inversa não se aplica a FREE_TEXT.');
    }

    const links = await this.prisma.mapMarkerLink.findMany({
      where: {
        worldId: ctx.worldId,
        targetType,
        targetId,
        marker: {
          deletedAt: null,
          map: { deletedAt: null },
        },
      },
      include: {
        marker: {
          include: {
            map: {
              select: { id: true, name: true, visibility: true, createdById: true },
            },
            layer: { select: { id: true, name: true, color: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return links
      .filter(
        (l) =>
          this.accessControl.canReadItem(ctx, l.marker) &&
          this.accessControl.canReadItem(ctx, l.marker.map),
      )
      .map((l) => ({
        linkId: l.id,
        linkLabel: l.label,
        marker: {
          id: l.marker.id,
          label: l.marker.label,
          kind: l.marker.kind,
          x: l.marker.x,
          y: l.marker.y,
          icon: l.marker.icon,
          color: l.marker.color,
          layer: l.marker.layer,
        },
        map: {
          id: l.marker.map.id,
          name: l.marker.map.name,
        },
      }));
  }

  // ============================================================================
  // VALIDAÇÕES INTERNAS
  // ============================================================================

  private validateGeometry(kind: MarkerKind, geometry?: GeometryPointDto[]): void {
    if (kind === MarkerKind.POLYGON && (!geometry || geometry.length < 3)) {
      throw new BadRequestException('Marcadores do tipo POLYGON exigem ao menos 3 pontos em geometry.');
    }
    if (kind === MarkerKind.POLYLINE && (!geometry || geometry.length < 2)) {
      throw new BadRequestException('Marcadores do tipo POLYLINE exigem ao menos 2 pontos em geometry.');
    }
  }

  private validateZoomRange(minZoom?: number | null, maxZoom?: number | null): void {
    if (minZoom != null && maxZoom != null && minZoom > maxZoom) {
      throw new BadRequestException('minZoom não pode ser maior que maxZoom.');
    }
  }

  private async validateMarkerLink(
    ctx: WorldAccessContext,
    link: MarkerLinkInputDto,
  ): Promise<void> {
    if (link.targetType === MarkerTargetType.FREE_TEXT) {
      if (!link.freeText?.trim()) {
        throw new BadRequestException('freeText é obrigatório quando targetType = FREE_TEXT.');
      }
      return;
    }

    if (!link.targetId) {
      throw new BadRequestException(`targetId é obrigatório para targetType = ${link.targetType}.`);
    }

    // Mundos válidos para vínculo: o próprio mundo ou o mundo UNIVERSE do mesmo projeto
    const allowedWorldIds = [ctx.worldId];
    if (ctx.worldType !== WorldType.UNIVERSE && link.targetType !== MarkerTargetType.MAP) {
      const universeWorld = await this.prisma.world.findFirst({
        where: { projectId: ctx.projectId, type: WorldType.UNIVERSE },
        select: { id: true },
      });
      if (universeWorld) {
        allowedWorldIds.push(universeWorld.id);
      }
    }

    switch (link.targetType) {
      case MarkerTargetType.DOCUMENT: {
        const doc = await this.prisma.document.findFirst({
          where: { id: link.targetId, worldId: { in: allowedWorldIds }, deletedAt: null },
          select: { id: true },
        });
        if (!doc) {
          throw new BadRequestException('Documento vinculado não encontrado neste mundo/universo.');
        }
        return;
      }
      case MarkerTargetType.ENTITY: {
        const entity = await this.prisma.worldEntity.findFirst({
          where: { id: link.targetId, worldId: { in: allowedWorldIds }, deletedAt: null },
          select: { id: true },
        });
        if (!entity) {
          throw new BadRequestException('Entidade vinculada não encontrada neste mundo/universo.');
        }
        return;
      }
      case MarkerTargetType.TIMELINE_EVENT: {
        const event = await this.prisma.timelineEvent.findFirst({
          where: { id: link.targetId, worldId: { in: allowedWorldIds }, deletedAt: null },
          select: { id: true },
        });
        if (!event) {
          throw new BadRequestException('Evento vinculado não encontrado neste mundo/universo.');
        }
        return;
      }
      case MarkerTargetType.MAP: {
        const targetMap = await this.prisma.worldMap.findFirst({
          where: { id: link.targetId, worldId: ctx.worldId, deletedAt: null },
          select: { id: true },
        });
        if (!targetMap) {
          throw new BadRequestException('Mapa vinculado não encontrado neste mundo.');
        }
        return;
      }
    }
  }
}
