import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TimelineLinkType, Visibility, WorldType } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import {
  parseCalendarConfig,
  validateDateAgainstCalendar,
} from '../../common/utils/calendar.util';
import { CursorPage, decodeCursor, encodeCursor } from '../../common/utils/cursor.util';
import { throwVersionConflict } from '../../common/utils/optimistic-lock.util';
import { extractPlainTextFromTipTap } from '../../common/utils/tiptap.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { CreateEraDto } from './dto/create-era.dto';
import { CreateEventDto, EventLocationInputDto, EventParticipantInputDto, LinkEventDto } from './dto/create-event.dto';
import { QueryEventsDto } from './dto/query-events.dto';
import { UpdateEraDto } from './dto/update-era.dto';
import { UpdateEventDto } from './dto/update-event.dto';

@Injectable()
export class TimelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  // ============================================================================
  // ERAS
  // ============================================================================

  async listEras(ctx: WorldAccessContext) {
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);
    return this.prisma.timelineEra.findMany({
      where: {
        worldId: ctx.worldId,
        deletedAt: null,
        ...visibilityWhere,
      },
      orderBy: [{ startYear: 'asc' }, { sortOrder: 'asc' }],
    });
  }

  async createEra(ctx: WorldAccessContext, dto: CreateEraDto) {
    if (dto.endYear !== undefined && dto.endYear !== null && dto.endYear < dto.startYear) {
      throw new BadRequestException('endYear não pode ser menor que startYear.');
    }

    return this.prisma.timelineEra.create({
      data: {
        worldId: ctx.worldId,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        startYear: dto.startYear,
        endYear: dto.endYear ?? null,
        color: dto.color ?? '#D97706',
        sortOrder: dto.sortOrder ?? 0,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
      },
    });
  }

  async updateEra(ctx: WorldAccessContext, eraId: string, dto: UpdateEraDto) {
    const existing = await this.prisma.timelineEra.findFirst({
      where: { id: eraId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Era não encontrada neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    const nextStart = dto.startYear ?? existing.startYear;
    const nextEnd = dto.endYear !== undefined ? dto.endYear : existing.endYear;
    if (nextEnd !== null && nextEnd < nextStart) {
      throw new BadRequestException('endYear não pode ser menor que startYear.');
    }

    const updated = await this.prisma.timelineEra.updateMany({
      where: {
        id: eraId,
        worldId: ctx.worldId,
        version: dto.version,
        deletedAt: null,
      },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.startYear !== undefined ? { startYear: dto.startYear } : {}),
        ...(dto.endYear !== undefined ? { endYear: dto.endYear } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.timelineEra.findFirst({
        where: { id: eraId, worldId: ctx.worldId, deletedAt: null },
      });
      throwVersionConflict('TimelineEra', dto.version, current as unknown as Record<string, unknown>);
    }

    return this.prisma.timelineEra.findUniqueOrThrow({ where: { id: eraId } });
  }

  async deleteEra(ctx: WorldAccessContext, eraId: string): Promise<{ message: string }> {
    const existing = await this.prisma.timelineEra.findFirst({
      where: { id: eraId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Era não encontrada neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.timelineEra.update({
      where: { id: eraId },
      data: { deletedAt: new Date(), deletedById: ctx.userId },
    });

    return { message: 'Era movida para a lixeira.' };
  }

  // ============================================================================
  // EVENTOS
  // ============================================================================

  async queryEvents(
    ctx: WorldAccessContext,
    query: QueryEventsDto,
  ): Promise<CursorPage<Record<string, unknown>> & { universeEvents?: Record<string, unknown>[] }> {
    const limit = query.limit ?? 20;
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);

    const andConditions: Prisma.TimelineEventWhereInput[] = [
      { worldId: ctx.worldId, deletedAt: null },
      visibilityWhere,
    ];

    if (query.toYear !== undefined) {
      andConditions.push({ startYear: { lte: query.toYear } });
    }
    if (query.fromYear !== undefined) {
      andConditions.push({
        OR: [
          { endYear: { gte: query.fromYear } },
          { endYear: null, startYear: { gte: query.fromYear } },
        ],
      });
    }
    if (query.eventType) {
      andConditions.push({ eventType: query.eventType });
    }
    if (query.eraId) {
      andConditions.push({ eraId: query.eraId });
    }
    if (query.tag) {
      andConditions.push({ tags: { has: query.tag } });
    }
    if (query.entityId) {
      andConditions.push({ participants: { some: { entityId: query.entityId } } });
    }
    if (query.track) {
      andConditions.push({ track: query.track });
    }
    if (query.minImportance !== undefined) {
      andConditions.push({ importance: { gte: query.minImportance } });
    }

    if (query.cursor) {
      const decoded = decodeCursor<{ startYear: number; id: string }>(query.cursor);
      andConditions.push({
        OR: [
          { startYear: { gt: Number(decoded.startYear) } },
          { startYear: Number(decoded.startYear), id: { gt: String(decoded.id) } },
        ],
      });
    }

    const items = await this.prisma.timelineEvent.findMany({
      where: { AND: andConditions },
      include: {
        era: { select: { id: true, name: true, color: true } },
        participants: {
          include: {
            entity: { select: { id: true, name: true, entityType: true, visibility: true, createdById: true } },
          },
        },
        locations: {
          select: { id: true, mapId: true, markerId: true },
        },
        outgoingLinks: {
          include: {
            targetEvent: {
              select: {
                id: true,
                worldId: true,
                title: true,
                startYear: true,
                visibility: true,
                createdById: true,
                world: { select: { id: true, name: true, type: true } },
              },
            },
          },
        },
      },
      orderBy: [{ startYear: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;
    const last = pageItems[pageItems.length - 1];
    const nextCursor = hasMore && last ? encodeCursor({ startYear: last.startYear, id: last.id }) : null;

    const sanitizedItems = pageItems.map((ev) => ({
      ...ev,
      participants: ev.participants.filter((p) => this.accessControl.canReadItem(ctx, p.entity)),
      outgoingLinks: ev.outgoingLinks.filter((l) =>
        this.accessControl.canReadItem(ctx, l.targetEvent),
      ),
    }));

    let universeEvents: Record<string, unknown>[] | undefined;
    if (query.includeUniverseEvents && ctx.worldType === WorldType.PLANET) {
      const universeWorld = await this.prisma.world.findFirst({
        where: { projectId: ctx.projectId, type: WorldType.UNIVERSE },
        select: { id: true },
      });

      if (universeWorld) {
        const universeAnd: Prisma.TimelineEventWhereInput[] = [
          { worldId: universeWorld.id, deletedAt: null },
          visibilityWhere,
        ];
        if (query.toYear !== undefined) {
          universeAnd.push({ startYear: { lte: query.toYear } });
        }
        if (query.fromYear !== undefined) {
          universeAnd.push({
            OR: [
              { endYear: { gte: query.fromYear } },
              { endYear: null, startYear: { gte: query.fromYear } },
            ],
          });
        }
        universeEvents = await this.prisma.timelineEvent.findMany({
          where: { AND: universeAnd },
          select: {
            id: true,
            worldId: true,
            title: true,
            summary: true,
            eventType: true,
            importance: true,
            startYear: true,
            endYear: true,
            track: true,
            tags: true,
            visibility: true,
          },
          orderBy: [{ startYear: 'asc' }, { id: 'asc' }],
          take: 100,
        });
      }
    }

    return {
      data: sanitizedItems,
      meta: { nextCursor, hasMore },
      ...(universeEvents !== undefined ? { universeEvents } : {}),
    };
  }

  async getEvent(ctx: WorldAccessContext, eventId: string) {
    const event = await this.prisma.timelineEvent.findFirst({
      where: { id: eventId, worldId: ctx.worldId, deletedAt: null },
      include: {
        era: { select: { id: true, name: true, color: true } },
        participants: {
          include: {
            entity: {
              select: {
                id: true,
                name: true,
                entityType: true,
                visibility: true,
                createdById: true,
              },
            },
          },
        },
        locations: {
          include: {
            map: { select: { id: true, name: true } },
            marker: { select: { id: true, label: true, x: true, y: true } },
          },
        },
        outgoingLinks: {
          include: {
            targetEvent: {
              select: {
                id: true,
                worldId: true,
                title: true,
                startYear: true,
                visibility: true,
                createdById: true,
                world: { select: { id: true, name: true, type: true } },
              },
            },
          },
        },
        incomingLinks: {
          include: {
            sourceEvent: {
              select: {
                id: true,
                worldId: true,
                title: true,
                startYear: true,
                visibility: true,
                createdById: true,
                world: { select: { id: true, name: true, type: true } },
              },
            },
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, event);

    return {
      ...event,
      participants: event.participants.filter((p) => this.accessControl.canReadItem(ctx, p.entity)),
      outgoingLinks: event.outgoingLinks.filter((l) =>
        this.accessControl.canReadItem(ctx, l.targetEvent),
      ),
      incomingLinks: event.incomingLinks.filter((l) =>
        this.accessControl.canReadItem(ctx, l.sourceEvent),
      ),
    };
  }

  async createEvent(ctx: WorldAccessContext, dto: CreateEventDto) {
    await this.validateEventDates(ctx.worldId, {
      startYear: dto.startYear,
      startMonth: dto.startMonth,
      startDay: dto.startDay,
      endYear: dto.endYear,
      endMonth: dto.endMonth,
      endDay: dto.endDay,
    });

    await this.validateWorldReferences(ctx.worldId, dto.eraId, dto.participants, dto.locations);

    const plainText = dto.description ? extractPlainTextFromTipTap(dto.description) : '';
    const tags = Array.from(new Set((dto.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)));

    return this.prisma.timelineEvent.create({
      data: {
        worldId: ctx.worldId,
        eraId: dto.eraId ?? null,
        title: dto.title.trim(),
        summary: dto.summary?.trim() ?? null,
        description: dto.description
          ? (dto.description as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        plainText,
        eventType: dto.eventType,
        importance: dto.importance ?? 3,
        startYear: dto.startYear,
        startMonth: dto.startMonth ?? null,
        startDay: dto.startDay ?? null,
        endYear: dto.endYear ?? null,
        endMonth: dto.endMonth ?? null,
        endDay: dto.endDay ?? null,
        track: dto.track?.trim() || 'main',
        tags,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
        ...(dto.participants?.length
          ? {
              participants: {
                create: dto.participants.map((p) => ({
                  entityId: p.entityId,
                  roleLabel: p.roleLabel?.trim() ?? null,
                })),
              },
            }
          : {}),
        ...(dto.locations?.length
          ? {
              locations: {
                create: dto.locations.map((l) => ({
                  mapId: l.mapId,
                  markerId: l.markerId ?? null,
                })),
              },
            }
          : {}),
      },
      include: {
        era: { select: { id: true, name: true, color: true } },
        participants: true,
        locations: true,
      },
    });
  }

  async updateEvent(ctx: WorldAccessContext, eventId: string, dto: UpdateEventDto) {
    const existing = await this.prisma.timelineEvent.findFirst({
      where: { id: eventId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Evento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.validateEventDates(ctx.worldId, {
      startYear: dto.startYear ?? existing.startYear,
      startMonth: dto.startMonth !== undefined ? dto.startMonth : existing.startMonth,
      startDay: dto.startDay !== undefined ? dto.startDay : existing.startDay,
      endYear: dto.endYear !== undefined ? dto.endYear : existing.endYear,
      endMonth: dto.endMonth !== undefined ? dto.endMonth : existing.endMonth,
      endDay: dto.endDay !== undefined ? dto.endDay : existing.endDay,
    });

    await this.validateWorldReferences(ctx.worldId, dto.eraId, dto.participants, dto.locations);

    const plainText =
      dto.description !== undefined
        ? dto.description
          ? extractPlainTextFromTipTap(dto.description)
          : ''
        : undefined;

    const tags =
      dto.tags !== undefined
        ? Array.from(new Set(dto.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)))
        : undefined;

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.timelineEvent.updateMany({
        where: {
          id: eventId,
          worldId: ctx.worldId,
          version: dto.version,
          deletedAt: null,
        },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.summary !== undefined ? { summary: dto.summary } : {}),
          ...(dto.description !== undefined
            ? {
                description: dto.description
                  ? (dto.description as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              }
            : {}),
          ...(plainText !== undefined ? { plainText } : {}),
          ...(dto.eraId !== undefined ? { eraId: dto.eraId } : {}),
          ...(dto.eventType !== undefined ? { eventType: dto.eventType } : {}),
          ...(dto.importance !== undefined ? { importance: dto.importance } : {}),
          ...(dto.startYear !== undefined ? { startYear: dto.startYear } : {}),
          ...(dto.startMonth !== undefined ? { startMonth: dto.startMonth } : {}),
          ...(dto.startDay !== undefined ? { startDay: dto.startDay } : {}),
          ...(dto.endYear !== undefined ? { endYear: dto.endYear } : {}),
          ...(dto.endMonth !== undefined ? { endMonth: dto.endMonth } : {}),
          ...(dto.endDay !== undefined ? { endDay: dto.endDay } : {}),
          ...(dto.track !== undefined ? { track: dto.track.trim() } : {}),
          ...(tags !== undefined ? { tags } : {}),
          ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
          version: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        const current = await tx.timelineEvent.findFirst({
          where: { id: eventId, worldId: ctx.worldId, deletedAt: null },
        });
        throwVersionConflict(
          'TimelineEvent',
          dto.version,
          current as unknown as Record<string, unknown>,
        );
      }

      if (dto.participants !== undefined) {
        await tx.timelineEventParticipant.deleteMany({ where: { eventId } });
        if (dto.participants.length > 0) {
          await tx.timelineEventParticipant.createMany({
            data: dto.participants.map((p) => ({
              eventId,
              entityId: p.entityId,
              roleLabel: p.roleLabel?.trim() ?? null,
            })),
          });
        }
      }

      if (dto.locations !== undefined) {
        await tx.timelineEventLocation.deleteMany({ where: { eventId } });
        if (dto.locations.length > 0) {
          await tx.timelineEventLocation.createMany({
            data: dto.locations.map((l) => ({
              eventId,
              mapId: l.mapId,
              markerId: l.markerId ?? null,
            })),
          });
        }
      }
    });

    return this.getEvent(ctx, eventId);
  }

  async deleteEvent(ctx: WorldAccessContext, eventId: string): Promise<{ message: string }> {
    const existing = await this.prisma.timelineEvent.findFirst({
      where: { id: eventId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Evento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.timelineEvent.update({
      where: { id: eventId },
      data: { deletedAt: new Date(), deletedById: ctx.userId },
    });

    return { message: 'Evento movido para a lixeira.' };
  }

  // ============================================================================
  // VÍNCULOS ENTRE EVENTOS (INCLUSIVE PLANETA <-> MUNDO UNIVERSO)
  // ============================================================================

  async addEventLink(ctx: WorldAccessContext, sourceEventId: string, dto: LinkEventDto) {
    if (sourceEventId === dto.targetEventId) {
      throw new BadRequestException('Um evento não pode ser vinculado a si mesmo.');
    }

    const source = await this.prisma.timelineEvent.findFirst({
      where: { id: sourceEventId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!source) {
      throw new NotFoundException('Evento de origem não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, source);

    const target = await this.prisma.timelineEvent.findFirst({
      where: { id: dto.targetEventId, deletedAt: null },
      include: { world: { select: { id: true, projectId: true, type: true } } },
    });
    if (!target || target.world.projectId !== ctx.projectId) {
      throw new NotFoundException('Evento de destino não encontrado neste projeto.');
    }
    this.accessControl.assertCanReadItem(ctx, target);

    const linkType = dto.linkType ?? TimelineLinkType.COSMIC_LINK;
    const isSameWorld = target.worldId === ctx.worldId;
    const involvesUniverse =
      ctx.worldType === WorldType.UNIVERSE || target.world.type === WorldType.UNIVERSE;

    if (!isSameWorld && !involvesUniverse) {
      throw new BadRequestException(
        'Vínculos entre mundos diferentes só são permitidos com o mundo Universo do projeto.',
      );
    }

    if (linkType === TimelineLinkType.COSMIC_LINK && !involvesUniverse) {
      throw new BadRequestException(
        'Vínculos do tipo COSMIC_LINK exigem que um dos eventos pertença ao mundo Universo.',
      );
    }

    return this.prisma.timelineEventLink.create({
      data: {
        sourceEventId,
        targetEventId: target.id,
        linkType,
      },
      include: {
        targetEvent: {
          select: {
            id: true,
            worldId: true,
            title: true,
            startYear: true,
            world: { select: { id: true, name: true, type: true } },
          },
        },
      },
    });
  }

  async removeEventLink(
    ctx: WorldAccessContext,
    sourceEventId: string,
    linkId: string,
  ): Promise<{ message: string }> {
    const source = await this.prisma.timelineEvent.findFirst({
      where: { id: sourceEventId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!source) {
      throw new NotFoundException('Evento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, source);

    const deleted = await this.prisma.timelineEventLink.deleteMany({
      where: { id: linkId, sourceEventId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException('Vínculo não encontrado.');
    }

    return { message: 'Vínculo removido com sucesso.' };
  }

  // ============================================================================
  // VALIDAÇÕES INTERNAS
  // ============================================================================

  private async validateEventDates(
    worldId: string,
    dates: {
      startYear: number;
      startMonth?: number | null;
      startDay?: number | null;
      endYear?: number | null;
      endMonth?: number | null;
      endDay?: number | null;
    },
  ): Promise<void> {
    const world = await this.prisma.world.findUniqueOrThrow({
      where: { id: worldId },
      select: { calendarConfig: true },
    });

    const calendar = parseCalendarConfig(world.calendarConfig);
    validateDateAgainstCalendar(calendar, dates.startMonth, dates.startDay);
    validateDateAgainstCalendar(calendar, dates.endMonth, dates.endDay);

    if (dates.endYear !== undefined && dates.endYear !== null) {
      const startTuple = [dates.startYear, dates.startMonth ?? 0, dates.startDay ?? 0];
      const endTuple = [dates.endYear, dates.endMonth ?? 0, dates.endDay ?? 0];
      for (let i = 0; i < 3; i++) {
        if (endTuple[i] < startTuple[i]) {
          throw new BadRequestException('A data de término não pode ser anterior à data de início.');
        }
        if (endTuple[i] > startTuple[i]) break;
      }
    }
  }

  private async validateWorldReferences(
    worldId: string,
    eraId?: string | null,
    participants?: EventParticipantInputDto[],
    locations?: EventLocationInputDto[],
  ): Promise<void> {
    if (eraId) {
      const era = await this.prisma.timelineEra.findFirst({
        where: { id: eraId, worldId, deletedAt: null },
        select: { id: true },
      });
      if (!era) {
        throw new BadRequestException('eraId não pertence a este mundo.');
      }
    }

    if (participants && participants.length > 0) {
      const uniqueIds = Array.from(new Set(participants.map((p) => p.entityId)));
      const found = await this.prisma.worldEntity.count({
        where: { id: { in: uniqueIds }, worldId, deletedAt: null },
      });
      if (found !== uniqueIds.length) {
        throw new BadRequestException(
          'Um ou mais participantes não existem ou não pertencem a este mundo.',
        );
      }
    }

    if (locations && locations.length > 0) {
      const mapIds = Array.from(new Set(locations.map((l) => l.mapId)));
      const mapsFound = await this.prisma.worldMap.count({
        where: { id: { in: mapIds }, worldId, deletedAt: null },
      });
      if (mapsFound !== mapIds.length) {
        throw new BadRequestException('Um ou mais mapas não pertencem a este mundo.');
      }

      const markerIds = Array.from(
        new Set(locations.map((l) => l.markerId).filter((id): id is string => Boolean(id))),
      );
      if (markerIds.length > 0) {
        const markersFound = await this.prisma.mapMarker.count({
          where: { id: { in: markerIds }, worldId, deletedAt: null },
        });
        if (markersFound !== markerIds.length) {
          throw new BadRequestException('Um ou mais marcadores não pertencem a este mundo.');
        }
      }
    }
  }
}
