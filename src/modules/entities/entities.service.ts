import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ContentSourceType,
  ContentTargetType,
  EntityType,
  Prisma,
  RelationshipType,
  Visibility,
} from '@prisma/client';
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
import { StorageService } from '../../infra/storage/storage.service';
import { BacklinksService } from '../documents/backlinks.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { CreateEntityDto, QueryEntitiesDto, UpdateEntityDto } from './dto/entity.dto';
import {
  CreateRelationshipDto,
  QueryGraphDto,
  UpsertEntitySchemaDto,
} from './dto/relationship.dto';

const FAMILY_RELATIONSHIP_TYPES: RelationshipType[] = [
  RelationshipType.PARENT,
  RelationshipType.CHILD,
  RelationshipType.SPOUSE,
  RelationshipType.SIBLING,
];

@Injectable()
export class EntitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly backlinks: BacklinksService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async listEntities(
    ctx: WorldAccessContext,
    query: QueryEntitiesDto,
  ): Promise<CursorPage<Record<string, unknown>>> {
    const limit = query.limit ?? 20;
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);

    const andConditions: Prisma.WorldEntityWhereInput[] = [
      { worldId: ctx.worldId, deletedAt: null },
      visibilityWhere,
    ];

    if (query.entityType) {
      andConditions.push({ entityType: query.entityType });
    }
    if (query.customTypeName) {
      andConditions.push({ customTypeName: query.customTypeName });
    }
    if (query.tag) {
      andConditions.push({ tags: { has: query.tag } });
    }
    if (query.search?.trim()) {
      andConditions.push({
        name: { contains: query.search.trim(), mode: 'insensitive' },
      });
    }
    if (query.cursor) {
      const decoded = decodeCursor<{ name: string; id: string }>(query.cursor);
      andConditions.push({
        OR: [
          { name: { gt: decoded.name } },
          { name: decoded.name, id: { gt: decoded.id } },
        ],
      });
    }

    const items = await this.prisma.worldEntity.findMany({
      where: { AND: andConditions },
      select: {
        id: true,
        worldId: true,
        entityType: true,
        customTypeName: true,
        name: true,
        aliases: true,
        titles: true,
        summary: true,
        imageFileId: true,
        birthYear: true,
        deathYear: true,
        attributes: true,
        tags: true,
        visibility: true,
        version: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;
    const last = pageItems[pageItems.length - 1];
    const nextCursor = hasMore && last ? encodeCursor({ name: last.name, id: last.id }) : null;

    return {
      data: pageItems,
      meta: { nextCursor, hasMore },
    };
  }

  async getEntity(ctx: WorldAccessContext, entityId: string) {
    const entity = await this.prisma.worldEntity.findFirst({
      where: { id: entityId, worldId: ctx.worldId, deletedAt: null },
      include: {
        imageFile: { select: { id: true, storageKey: true } },
        outgoingRelationships: {
          where: { deletedAt: null },
          include: {
            targetEntity: {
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
        incomingRelationships: {
          where: { deletedAt: null },
          include: {
            sourceEntity: {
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
      },
    });

    if (!entity) {
      throw new NotFoundException('Entidade não encontrada neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, entity);

    const [imageUrl, backlinks] = await Promise.all([
      entity.imageFile ? this.storage.getSignedDownloadUrl(entity.imageFile.storageKey) : null,
      this.backlinks.getBacklinks(ctx, ContentTargetType.ENTITY, entity.id),
    ]);

    return {
      ...entity,
      imageUrl,
      outgoingRelationships: entity.outgoingRelationships.filter(
        (r) =>
          this.accessControl.canReadItem(ctx, r) &&
          this.accessControl.canReadItem(ctx, r.targetEntity),
      ),
      incomingRelationships: entity.incomingRelationships.filter(
        (r) =>
          this.accessControl.canReadItem(ctx, r) &&
          this.accessControl.canReadItem(ctx, r.sourceEntity),
      ),
      backlinks,
    };
  }

  async createEntity(ctx: WorldAccessContext, dto: CreateEntityDto) {
    if (dto.entityType === EntityType.CUSTOM && !dto.customTypeName?.trim()) {
      throw new BadRequestException('customTypeName é obrigatório quando entityType = CUSTOM.');
    }

    await this.validateEntityDates(ctx.worldId, {
      birthYear: dto.birthYear,
      birthMonth: dto.birthMonth,
      birthDay: dto.birthDay,
      deathYear: dto.deathYear,
      deathMonth: dto.deathMonth,
      deathDay: dto.deathDay,
    });

    const plainText = dto.description ? extractPlainTextFromTipTap(dto.description) : '';
    const tags = Array.from(
      new Set((dto.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)),
    );

    const created = await this.prisma.worldEntity.create({
      data: {
        worldId: ctx.worldId,
        entityType: dto.entityType,
        customTypeName: dto.customTypeName?.trim() ?? null,
        name: dto.name.trim(),
        aliases: (dto.aliases ?? []).map((a) => a.trim()).filter(Boolean),
        titles: (dto.titles ?? []).map((t) => t.trim()).filter(Boolean),
        summary: dto.summary?.trim() ?? null,
        description: dto.description
          ? (dto.description as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        plainText,
        imageFileId: dto.imageFileId ?? null,
        birthYear: dto.birthYear ?? null,
        birthMonth: dto.birthMonth ?? null,
        birthDay: dto.birthDay ?? null,
        deathYear: dto.deathYear ?? null,
        deathMonth: dto.deathMonth ?? null,
        deathDay: dto.deathDay ?? null,
        attributes: (dto.attributes ?? {}) as Prisma.InputJsonValue,
        tags,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
      },
    });

    if (dto.description) {
      await this.backlinks.syncContentLinks({
        projectId: ctx.projectId,
        sourceWorldId: ctx.worldId,
        sourceType: ContentSourceType.ENTITY,
        sourceId: created.id,
        content: dto.description,
      });
    }

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'entity:created',
      payload: { entityId: created.id, entityType: created.entityType, name: created.name },
      visibility: created.visibility,
      createdById: created.createdById,
    });

    return created;
  }

  async updateEntity(ctx: WorldAccessContext, entityId: string, dto: UpdateEntityDto) {
    const existing = await this.prisma.worldEntity.findFirst({
      where: { id: entityId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Entidade não encontrada neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.validateEntityDates(ctx.worldId, {
      birthYear: dto.birthYear !== undefined ? dto.birthYear : existing.birthYear,
      birthMonth: dto.birthMonth !== undefined ? dto.birthMonth : existing.birthMonth,
      birthDay: dto.birthDay !== undefined ? dto.birthDay : existing.birthDay,
      deathYear: dto.deathYear !== undefined ? dto.deathYear : existing.deathYear,
      deathMonth: dto.deathMonth !== undefined ? dto.deathMonth : existing.deathMonth,
      deathDay: dto.deathDay !== undefined ? dto.deathDay : existing.deathDay,
    });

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

    const updated = await this.prisma.worldEntity.updateMany({
      where: {
        id: entityId,
        worldId: ctx.worldId,
        version: dto.version,
        deletedAt: null,
      },
      data: {
        ...(dto.customTypeName !== undefined ? { customTypeName: dto.customTypeName } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.aliases !== undefined
          ? { aliases: dto.aliases.map((a) => a.trim()).filter(Boolean) }
          : {}),
        ...(dto.titles !== undefined
          ? { titles: dto.titles.map((t) => t.trim()).filter(Boolean) }
          : {}),
        ...(dto.summary !== undefined ? { summary: dto.summary } : {}),
        ...(dto.description !== undefined
          ? {
              description: dto.description
                ? (dto.description as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
        ...(plainText !== undefined ? { plainText } : {}),
        ...(dto.imageFileId !== undefined ? { imageFileId: dto.imageFileId } : {}),
        ...(dto.birthYear !== undefined ? { birthYear: dto.birthYear } : {}),
        ...(dto.birthMonth !== undefined ? { birthMonth: dto.birthMonth } : {}),
        ...(dto.birthDay !== undefined ? { birthDay: dto.birthDay } : {}),
        ...(dto.deathYear !== undefined ? { deathYear: dto.deathYear } : {}),
        ...(dto.deathMonth !== undefined ? { deathMonth: dto.deathMonth } : {}),
        ...(dto.deathDay !== undefined ? { deathDay: dto.deathDay } : {}),
        ...(dto.attributes !== undefined
          ? { attributes: dto.attributes as Prisma.InputJsonValue }
          : {}),
        ...(tags !== undefined ? { tags } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.worldEntity.findFirst({
        where: { id: entityId, worldId: ctx.worldId, deletedAt: null },
      });
      throwVersionConflict('WorldEntity', dto.version, current as unknown as Record<string, unknown>);
    }

    if (dto.description !== undefined) {
      await this.backlinks.syncContentLinks({
        projectId: ctx.projectId,
        sourceWorldId: ctx.worldId,
        sourceType: ContentSourceType.ENTITY,
        sourceId: entityId,
        content: dto.description ?? {},
      });
    }

    const fresh = await this.getEntity(ctx, entityId);
    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'entity:updated',
      payload: { entityId: fresh.id, entityType: fresh.entityType, name: fresh.name, version: fresh.version },
      visibility: fresh.visibility,
      createdById: fresh.createdById,
    });

    return fresh;
  }

  async deleteEntity(ctx: WorldAccessContext, entityId: string): Promise<{ message: string }> {
    const existing = await this.prisma.worldEntity.findFirst({
      where: { id: entityId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Entidade não encontrada neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.worldEntity.update({
      where: { id: entityId },
      data: { deletedAt: new Date(), deletedById: ctx.userId },
    });

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'entity:deleted',
      payload: { entityId: existing.id, entityType: existing.entityType },
      visibility: existing.visibility,
      createdById: existing.createdById,
    });

    return { message: 'Entidade movida para a lixeira.' };
  }

  // ============================================================================
  // RELACIONAMENTOS, ÁRVORE GENEALÓGICA E GRAFO
  // ============================================================================

  async createRelationship(
    ctx: WorldAccessContext,
    sourceEntityId: string,
    dto: CreateRelationshipDto,
  ) {
    if (sourceEntityId === dto.targetEntityId) {
      throw new BadRequestException('Uma entidade não pode se relacionar consigo mesma.');
    }
    if (
      dto.startYear !== undefined &&
      dto.startYear !== null &&
      dto.endYear !== undefined &&
      dto.endYear !== null &&
      dto.endYear < dto.startYear
    ) {
      throw new BadRequestException('endYear não pode ser menor que startYear.');
    }

    const [source, target] = await Promise.all([
      this.prisma.worldEntity.findFirst({
        where: { id: sourceEntityId, worldId: ctx.worldId, deletedAt: null },
      }),
      this.prisma.worldEntity.findFirst({
        where: { id: dto.targetEntityId, worldId: ctx.worldId, deletedAt: null },
      }),
    ]);

    if (!source) {
      throw new NotFoundException('Entidade de origem não encontrada neste mundo.');
    }
    if (!target) {
      throw new BadRequestException('Entidade de destino não encontrada neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, source);
    this.accessControl.assertCanReadItem(ctx, target);

    return this.prisma.entityRelationship.create({
      data: {
        worldId: ctx.worldId,
        sourceEntityId,
        targetEntityId: dto.targetEntityId,
        relationshipType: dto.relationshipType,
        customLabel: dto.customLabel?.trim() ?? null,
        isBidirectional: dto.isBidirectional ?? false,
        startYear: dto.startYear ?? null,
        endYear: dto.endYear ?? null,
        notes: dto.notes?.trim() ?? null,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
      },
      include: {
        targetEntity: { select: { id: true, name: true, entityType: true } },
      },
    });
  }

  async deleteRelationship(
    ctx: WorldAccessContext,
    entityId: string,
    relationshipId: string,
  ): Promise<{ message: string }> {
    const rel = await this.prisma.entityRelationship.findFirst({
      where: {
        id: relationshipId,
        worldId: ctx.worldId,
        deletedAt: null,
        OR: [{ sourceEntityId: entityId }, { targetEntityId: entityId }],
      },
    });
    if (!rel) {
      throw new NotFoundException('Relacionamento não encontrado.');
    }
    this.accessControl.assertCanWriteItem(ctx, rel);

    await this.prisma.entityRelationship.update({
      where: { id: relationshipId },
      data: { deletedAt: new Date() },
    });

    return { message: 'Relacionamento removido.' };
  }

  /**
   * Monta árvore genealógica (`familyOnly=true`) ou grafo de relações em BFS por nível (sem N+1).
   */
  async getRelationshipGraph(
    ctx: WorldAccessContext,
    rootEntityId: string,
    query: QueryGraphDto,
  ) {
    const root = await this.prisma.worldEntity.findFirst({
      where: { id: rootEntityId, worldId: ctx.worldId, deletedAt: null },
      select: {
        id: true,
        name: true,
        entityType: true,
        titles: true,
        birthYear: true,
        deathYear: true,
        visibility: true,
        createdById: true,
      },
    });
    if (!root) {
      throw new NotFoundException('Entidade raiz não encontrada neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, root);

    const maxDepth = Math.min(Math.max(query.depth ?? 2, 1), 3);
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);

    const visitedIds = new Set<string>([root.id]);
    let frontier = [root.id];
    const edgeMap = new Map<
      string,
      {
        id: string;
        sourceEntityId: string;
        targetEntityId: string;
        relationshipType: RelationshipType;
        customLabel: string | null;
        isBidirectional: boolean;
      }
    >();

    for (let level = 0; level < maxDepth && frontier.length > 0; level++) {
      const rels = await this.prisma.entityRelationship.findMany({
        where: {
          worldId: ctx.worldId,
          deletedAt: null,
          ...visibilityWhere,
          ...(query.familyOnly ? { relationshipType: { in: FAMILY_RELATIONSHIP_TYPES } } : {}),
          OR: [
            { sourceEntityId: { in: frontier } },
            { targetEntityId: { in: frontier } },
          ],
        },
        select: {
          id: true,
          sourceEntityId: true,
          targetEntityId: true,
          relationshipType: true,
          customLabel: true,
          isBidirectional: true,
        },
      });

      const nextFrontier = new Set<string>();
      for (const rel of rels) {
        edgeMap.set(rel.id, rel);
        if (!visitedIds.has(rel.sourceEntityId)) {
          visitedIds.add(rel.sourceEntityId);
          nextFrontier.add(rel.sourceEntityId);
        }
        if (!visitedIds.has(rel.targetEntityId)) {
          visitedIds.add(rel.targetEntityId);
          nextFrontier.add(rel.targetEntityId);
        }
      }
      frontier = Array.from(nextFrontier);
    }

    const allNodes = await this.prisma.worldEntity.findMany({
      where: {
        id: { in: Array.from(visitedIds) },
        worldId: ctx.worldId,
        deletedAt: null,
        ...visibilityWhere,
      },
      select: {
        id: true,
        name: true,
        entityType: true,
        customTypeName: true,
        titles: true,
        birthYear: true,
        deathYear: true,
        imageFileId: true,
      },
    });

    const visibleNodeIds = new Set(allNodes.map((n) => n.id));
    const visibleEdges = Array.from(edgeMap.values()).filter(
      (e) => visibleNodeIds.has(e.sourceEntityId) && visibleNodeIds.has(e.targetEntityId),
    );

    return {
      rootId: root.id,
      depth: maxDepth,
      familyOnly: Boolean(query.familyOnly),
      nodes: allNodes,
      edges: visibleEdges,
    };
  }

  async getBacklinks(ctx: WorldAccessContext, entityId: string) {
    const entity = await this.prisma.worldEntity.findFirst({
      where: { id: entityId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!entity) {
      throw new NotFoundException('Entidade não encontrada neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, entity);

    return this.backlinks.getBacklinks(ctx, ContentTargetType.ENTITY, entityId);
  }

  // ============================================================================
  // TEMPLATES DE CAMPOS CUSTOMIZADOS (ENTITY TYPE SCHEMAS)
  // ============================================================================

  async listSchemas(ctx: WorldAccessContext) {
    return this.prisma.entityTypeSchema.findMany({
      where: {
        projectId: ctx.projectId,
        OR: [{ worldId: ctx.worldId }, { worldId: null }],
      },
      orderBy: [{ entityType: 'asc' }, { customTypeName: 'asc' }],
    });
  }

  async upsertSchema(ctx: WorldAccessContext, dto: UpsertEntitySchemaDto) {
    const existing = await this.prisma.entityTypeSchema.findFirst({
      where: {
        projectId: ctx.projectId,
        worldId: ctx.worldId,
        entityType: dto.entityType,
        customTypeName: dto.customTypeName ?? null,
      },
    });

    const fieldsJson = dto.fieldsSchema as unknown as Prisma.InputJsonValue;

    if (existing) {
      return this.prisma.entityTypeSchema.update({
        where: { id: existing.id },
        data: { fieldsSchema: fieldsJson },
      });
    }

    return this.prisma.entityTypeSchema.create({
      data: {
        projectId: ctx.projectId,
        worldId: ctx.worldId,
        entityType: dto.entityType,
        customTypeName: dto.customTypeName ?? null,
        fieldsSchema: fieldsJson,
      },
    });
  }

  private async validateEntityDates(
    worldId: string,
    dates: {
      birthYear?: number | null;
      birthMonth?: number | null;
      birthDay?: number | null;
      deathYear?: number | null;
      deathMonth?: number | null;
      deathDay?: number | null;
    },
  ): Promise<void> {
    if (
      dates.birthMonth == null &&
      dates.birthDay == null &&
      dates.deathMonth == null &&
      dates.deathDay == null
    ) {
      if (
        dates.birthYear != null &&
        dates.deathYear != null &&
        dates.deathYear < dates.birthYear
      ) {
        throw new BadRequestException('deathYear não pode ser menor que birthYear.');
      }
      return;
    }

    const world = await this.prisma.world.findUniqueOrThrow({
      where: { id: worldId },
      select: { calendarConfig: true },
    });
    const calendar = parseCalendarConfig(world.calendarConfig);
    validateDateAgainstCalendar(calendar, dates.birthMonth, dates.birthDay);
    validateDateAgainstCalendar(calendar, dates.deathMonth, dates.deathDay);

    if (dates.birthYear != null && dates.deathYear != null && dates.deathYear < dates.birthYear) {
      throw new BadRequestException('deathYear não pode ser menor que birthYear.');
    }
  }
}
