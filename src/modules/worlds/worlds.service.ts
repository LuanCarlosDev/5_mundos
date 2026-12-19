import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityType, Prisma, ProjectRole } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { parseCalendarConfig } from '../../common/utils/calendar.util';
import { throwVersionConflict } from '../../common/utils/optimistic-lock.util';
import { slugify } from '../../common/utils/slug.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UpdateWorldDto } from './dto/update-world.dto';

@Injectable()
export class WorldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  async findAllByProject(projectId: string, userId: string) {
    await this.accessControl.requireProjectAccess(projectId, userId);

    return this.prisma.world.findMany({
      where: { projectId },
      orderBy: { orderIndex: 'asc' },
    });
  }

  async findOne(projectId: string, worldId: string, userId: string) {
    await this.accessControl.requireWorldAccess(projectId, worldId, userId);

    return this.prisma.world.findUniqueOrThrow({
      where: { id: worldId },
    });
  }

  async update(projectId: string, worldId: string, userId: string, dto: UpdateWorldDto) {
    await this.accessControl.requireWorldAccess(projectId, worldId, userId, ProjectRole.ADMIN);

    const validatedCalendar =
      dto.calendarConfig !== undefined
        ? (parseCalendarConfig(dto.calendarConfig) as unknown as Prisma.InputJsonValue)
        : undefined;

    let nextSlug: string | undefined;
    if (dto.name !== undefined) {
      const baseSlug = slugify(dto.name);
      const conflict = await this.prisma.world.findFirst({
        where: { projectId, slug: baseSlug, NOT: { id: worldId } },
        select: { id: true },
      });
      nextSlug = conflict ? `${baseSlug}-${worldId.slice(0, 6)}` : baseSlug;
    }

    const updated = await this.prisma.world.updateMany({
      where: {
        id: worldId,
        projectId,
        version: dto.version,
      },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim(), slug: nextSlug } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.coverFileId !== undefined ? { coverFileId: dto.coverFileId } : {}),
        ...(validatedCalendar !== undefined ? { calendarConfig: validatedCalendar } : {}),
        ...(dto.settings !== undefined
          ? { settings: dto.settings as Prisma.InputJsonValue }
          : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.world.findFirst({
        where: { id: worldId, projectId },
      });
      if (!current) {
        throw new NotFoundException('Mundo não encontrado neste projeto.');
      }
      throwVersionConflict('World', dto.version, current as unknown as Record<string, unknown>);
    }

    return this.prisma.world.findUniqueOrThrow({ where: { id: worldId } });
  }

  async getOverview(projectId: string, worldId: string, userId: string) {
    const ctx = await this.accessControl.requireWorldAccess(projectId, worldId, userId);
    const world = await this.prisma.world.findUniqueOrThrow({
      where: { id: worldId },
    });

    const visibilityFilter = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);

    const [
      erasCount,
      eventsCount,
      mapsCount,
      documentsCount,
      charactersCount,
      otherEntitiesCount,
      recentDocuments,
      recentEvents,
    ] = await Promise.all([
      this.prisma.timelineEra.count({
        where: { worldId, deletedAt: null, ...visibilityFilter },
      }),
      this.prisma.timelineEvent.count({
        where: { worldId, deletedAt: null, ...visibilityFilter },
      }),
      this.prisma.worldMap.count({
        where: { worldId, deletedAt: null, ...visibilityFilter },
      }),
      this.prisma.document.count({
        where: { worldId, deletedAt: null, ...visibilityFilter },
      }),
      this.prisma.worldEntity.count({
        where: {
          worldId,
          entityType: EntityType.CHARACTER,
          deletedAt: null,
          ...visibilityFilter,
        },
      }),
      this.prisma.worldEntity.count({
        where: {
          worldId,
          entityType: { not: EntityType.CHARACTER },
          deletedAt: null,
          ...visibilityFilter,
        },
      }),
      this.prisma.document.findMany({
        where: { worldId, deletedAt: null, ...visibilityFilter },
        select: { id: true, title: true, category: true, status: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
      this.prisma.timelineEvent.findMany({
        where: { worldId, deletedAt: null, ...visibilityFilter },
        select: { id: true, title: true, startYear: true, eventType: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
    ]);

    return {
      world,
      counts: {
        eras: erasCount,
        timelineEvents: eventsCount,
        maps: mapsCount,
        documents: documentsCount,
        characters: charactersCount,
        otherEntities: otherEntitiesCount,
      },
      recent: {
        documents: recentDocuments,
        timelineEvents: recentEvents,
      },
    };
  }
}
