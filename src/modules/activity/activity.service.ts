import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ActivityAction, Prisma } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import {
  ProjectAccessContext,
  WorldAccessContext,
} from '../../common/access-control/access-control.types';
import { CursorPage, decodeCursor, encodeCursor } from '../../common/utils/cursor.util';
import { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../infra/prisma/prisma.service';
import {
  QueryActivityDto,
  RestorableItemType,
  RestoreTrashItemDto,
  ToggleFavoriteOrRecentDto,
} from './dto/activity.dto';

@Injectable()
export class ActivityService {
  private readonly trashRetentionDays: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {
    this.trashRetentionDays = this.configService.get('TRASH_RETENTION_DAYS', { infer: true });
  }

  async record(params: {
    projectId: string;
    worldId?: string | null;
    actorId: string;
    action: ActivityAction;
    targetType: string;
    targetId: string;
    targetTitle?: string | null;
    diff?: Record<string, unknown> | null;
  }): Promise<void> {
    await this.prisma.activityLog.create({
      data: {
        projectId: params.projectId,
        worldId: params.worldId ?? null,
        actorId: params.actorId,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        targetTitle: params.targetTitle?.slice(0, 200) ?? null,
        diff: params.diff ? (params.diff as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
  }

  async listLogs(
    ctx: ProjectAccessContext,
    query: QueryActivityDto,
  ): Promise<CursorPage<Record<string, unknown>>> {
    const limit = query.limit ?? 20;
    if (query.worldId) {
      await this.accessControl.requireWorldAccess(ctx.projectId, query.worldId, ctx.userId);
    }

    const andConditions: Prisma.ActivityLogWhereInput[] = [{ projectId: ctx.projectId }];
    if (query.worldId) {
      andConditions.push({ worldId: query.worldId });
    }
    if (query.cursor) {
      const decoded = decodeCursor<{ createdAt: string; id: string }>(query.cursor);
      const cursorDate = new Date(decoded.createdAt);
      andConditions.push({
        OR: [
          { createdAt: { lt: cursorDate } },
          { createdAt: cursorDate, id: { lt: decoded.id } },
        ],
      });
    }

    const logs = await this.prisma.activityLog.findMany({
      where: { AND: andConditions },
      include: {
        actor: { select: { id: true, name: true, email: true, cursorColor: true } },
        world: { select: { id: true, name: true, type: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = logs.length > limit;
    const pageItems = hasMore ? logs.slice(0, limit) : logs;
    const last = pageItems[pageItems.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
        : null;

    return {
      data: pageItems,
      meta: { nextCursor, hasMore },
    };
  }

  async getAuditReport(
    ctx: ProjectAccessContext,
    options: { worldId?: string; limit?: number; format?: 'json' | 'text' },
  ) {
    if (options.worldId) {
      await this.accessControl.requireWorldAccess(ctx.projectId, options.worldId, ctx.userId);
    }

    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const logs = await this.prisma.activityLog.findMany({
      where: {
        projectId: ctx.projectId,
        ...(options.worldId ? { worldId: options.worldId } : {}),
      },
      include: {
        actor: { select: { id: true, name: true, email: true } },
        world: { select: { id: true, name: true, type: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });

    const actionLabels: Record<ActivityAction, string> = {
      CREATE: 'Criou',
      UPDATE: 'Editou',
      DELETE: 'Excluiu',
      RESTORE: 'Restaurou',
      INVITE: 'Convidou',
      ROLE_CHANGE: 'Alterou papel em',
      EXPORT: 'Exportou',
      IMPORT: 'Importou',
    };

    const entries = logs.map((log) => {
      const verb = actionLabels[log.action] ?? log.action;
      const titleSuffix = log.targetTitle ? ` "${log.targetTitle}"` : '';
      const worldSuffix = log.world ? ` no mundo "${log.world.name}"` : '';
      const quandoFormatado = log.createdAt.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
      });

      return {
        id: log.id,
        quando: {
          iso: log.createdAt.toISOString(),
          formatado: quandoFormatado,
        },
        quem: {
          id: log.actor.id,
          nome: log.actor.name,
          email: log.actor.email,
        },
        acao: log.action,
        oQueFez: `${verb} ${log.targetType}${titleSuffix}${worldSuffix}`,
        alvo: {
          tipo: log.targetType,
          id: log.targetId,
          titulo: log.targetTitle,
        },
        mundo: log.world ? { id: log.world.id, nome: log.world.name, tipo: log.world.type } : null,
        detalhes: log.diff,
      };
    });

    if (options.format === 'text') {
      const lines = [
        `RELATÓRIO DE AUDITORIA — Projeto ${ctx.projectId}`,
        `Gerado em: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
        `Total de registros: ${entries.length}`,
        '------------------------------------------------------------------------',
        ...entries.map(
          (e) =>
            `[${e.quando.formatado}] ${e.quem.nome} (${e.quem.email} | ID: ${e.quem.id}) -> ${e.oQueFez} (Alvo ID: ${e.alvo.id})`,
        ),
      ];
      return {
        format: 'text',
        generatedAt: new Date().toISOString(),
        total: entries.length,
        report: lines.join('\n'),
      };
    }

    return {
      format: 'json',
      projectId: ctx.projectId,
      worldId: options.worldId ?? null,
      generatedAt: new Date().toISOString(),
      total: entries.length,
      entries,
    };
  }

  // ============================================================================
  // LIXEIRA (SOFT DELETE) E RESTAURAÇÃO
  // ============================================================================

  async listTrash(ctx: WorldAccessContext) {
    const cutoff = new Date(Date.now() - this.trashRetentionDays * 24 * 60 * 60 * 1000);
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);
    const baseWhere = {
      worldId: ctx.worldId,
      deletedAt: { not: null, gte: cutoff },
      ...visibilityWhere,
    };

    const [docs, folders, entities, events, eras, maps, markers] = await Promise.all([
      this.prisma.document.findMany({
        where: baseWhere,
        select: { id: true, title: true, deletedAt: true, deletedById: true },
        orderBy: { deletedAt: 'desc' },
        take: 30,
      }),
      this.prisma.documentFolder.findMany({
        where: baseWhere,
        select: { id: true, name: true, deletedAt: true, deletedById: true },
        orderBy: { deletedAt: 'desc' },
        take: 30,
      }),
      this.prisma.worldEntity.findMany({
        where: baseWhere,
        select: { id: true, name: true, entityType: true, deletedAt: true, deletedById: true },
        orderBy: { deletedAt: 'desc' },
        take: 30,
      }),
      this.prisma.timelineEvent.findMany({
        where: baseWhere,
        select: { id: true, title: true, deletedAt: true, deletedById: true },
        orderBy: { deletedAt: 'desc' },
        take: 30,
      }),
      this.prisma.timelineEra.findMany({
        where: baseWhere,
        select: { id: true, name: true, deletedAt: true, deletedById: true },
        orderBy: { deletedAt: 'desc' },
        take: 30,
      }),
      this.prisma.worldMap.findMany({
        where: baseWhere,
        select: { id: true, name: true, deletedAt: true, deletedById: true },
        orderBy: { deletedAt: 'desc' },
        take: 30,
      }),
      this.prisma.mapMarker.findMany({
        where: baseWhere,
        select: { id: true, label: true, deletedAt: true, deletedById: true },
        orderBy: { deletedAt: 'desc' },
        take: 30,
      }),
    ]);

    const items: Array<{
      itemType: RestorableItemType;
      id: string;
      title: string;
      deletedAt: Date | null;
      deletedById: string | null;
      expiresAt: Date | null;
    }> = [
      ...docs.map((x) => this.mapTrashItem('DOCUMENT', x.id, x.title, x.deletedAt, x.deletedById)),
      ...folders.map((x) => this.mapTrashItem('FOLDER', x.id, x.name, x.deletedAt, x.deletedById)),
      ...entities.map((x) => this.mapTrashItem('ENTITY', x.id, x.name, x.deletedAt, x.deletedById)),
      ...events.map((x) =>
        this.mapTrashItem('TIMELINE_EVENT', x.id, x.title, x.deletedAt, x.deletedById),
      ),
      ...eras.map((x) =>
        this.mapTrashItem('TIMELINE_ERA', x.id, x.name, x.deletedAt, x.deletedById),
      ),
      ...maps.map((x) => this.mapTrashItem('MAP', x.id, x.name, x.deletedAt, x.deletedById)),
      ...markers.map((x) => this.mapTrashItem('MARKER', x.id, x.label, x.deletedAt, x.deletedById)),
    ];

    items.sort((a, b) => (b.deletedAt?.getTime() ?? 0) - (a.deletedAt?.getTime() ?? 0));

    return {
      retentionDays: this.trashRetentionDays,
      items,
    };
  }

  async restoreTrashItem(ctx: WorldAccessContext, dto: RestoreTrashItemDto) {
    const cutoff = new Date(Date.now() - this.trashRetentionDays * 24 * 60 * 60 * 1000);
    let title = '';

    switch (dto.itemType) {
      case 'DOCUMENT': {
        const rec = await this.prisma.document.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null, gte: cutoff } },
        });
        if (!rec) throw new NotFoundException('Documento não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.title;
        await this.prisma.document.update({
          where: { id: rec.id },
          data: { deletedAt: null, deletedById: null },
        });
        break;
      }
      case 'FOLDER': {
        const rec = await this.prisma.documentFolder.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null, gte: cutoff } },
        });
        if (!rec) throw new NotFoundException('Pasta não encontrada na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.documentFolder.update({
          where: { id: rec.id },
          data: { deletedAt: null, deletedById: null },
        });
        break;
      }
      case 'ENTITY': {
        const rec = await this.prisma.worldEntity.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null, gte: cutoff } },
        });
        if (!rec) throw new NotFoundException('Entidade não encontrada na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.worldEntity.update({
          where: { id: rec.id },
          data: { deletedAt: null, deletedById: null },
        });
        break;
      }
      case 'TIMELINE_EVENT': {
        const rec = await this.prisma.timelineEvent.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null, gte: cutoff } },
        });
        if (!rec) throw new NotFoundException('Evento não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.title;
        await this.prisma.timelineEvent.update({
          where: { id: rec.id },
          data: { deletedAt: null, deletedById: null },
        });
        break;
      }
      case 'TIMELINE_ERA': {
        const rec = await this.prisma.timelineEra.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null, gte: cutoff } },
        });
        if (!rec) throw new NotFoundException('Era não encontrada na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.timelineEra.update({
          where: { id: rec.id },
          data: { deletedAt: null, deletedById: null },
        });
        break;
      }
      case 'MAP': {
        const rec = await this.prisma.worldMap.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null, gte: cutoff } },
        });
        if (!rec) throw new NotFoundException('Mapa não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.worldMap.update({
          where: { id: rec.id },
          data: { deletedAt: null, deletedById: null },
        });
        break;
      }
      case 'MARKER': {
        const rec = await this.prisma.mapMarker.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null, gte: cutoff } },
        });
        if (!rec) throw new NotFoundException('Marcador não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.label;
        await this.prisma.mapMarker.update({
          where: { id: rec.id },
          data: { deletedAt: null, deletedById: null },
        });
        break;
      }
    }

    await this.record({
      projectId: ctx.projectId,
      worldId: ctx.worldId,
      actorId: ctx.userId,
      action: ActivityAction.RESTORE,
      targetType: dto.itemType,
      targetId: dto.itemId,
      targetTitle: title,
    });

    return { message: 'Item restaurado com sucesso.', itemType: dto.itemType, itemId: dto.itemId };
  }

  async purgeTrashItem(ctx: WorldAccessContext, dto: RestoreTrashItemDto) {
    let title = '';

    switch (dto.itemType) {
      case 'DOCUMENT': {
        const rec = await this.prisma.document.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null } },
        });
        if (!rec) throw new NotFoundException('Documento não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.title;
        await this.prisma.document.delete({ where: { id: rec.id } });
        break;
      }
      case 'FOLDER': {
        const rec = await this.prisma.documentFolder.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null } },
        });
        if (!rec) throw new NotFoundException('Pasta não encontrada na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.documentFolder.delete({ where: { id: rec.id } });
        break;
      }
      case 'ENTITY': {
        const rec = await this.prisma.worldEntity.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null } },
        });
        if (!rec) throw new NotFoundException('Entidade não encontrada na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.worldEntity.delete({ where: { id: rec.id } });
        break;
      }
      case 'TIMELINE_EVENT': {
        const rec = await this.prisma.timelineEvent.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null } },
        });
        if (!rec) throw new NotFoundException('Evento não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.title;
        await this.prisma.timelineEvent.delete({ where: { id: rec.id } });
        break;
      }
      case 'TIMELINE_ERA': {
        const rec = await this.prisma.timelineEra.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null } },
        });
        if (!rec) throw new NotFoundException('Era não encontrada na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.timelineEra.delete({ where: { id: rec.id } });
        break;
      }
      case 'MAP': {
        const rec = await this.prisma.worldMap.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null } },
        });
        if (!rec) throw new NotFoundException('Mapa não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.name;
        await this.prisma.worldMap.delete({ where: { id: rec.id } });
        break;
      }
      case 'MARKER': {
        const rec = await this.prisma.mapMarker.findFirst({
          where: { id: dto.itemId, worldId: ctx.worldId, deletedAt: { not: null } },
        });
        if (!rec) throw new NotFoundException('Marcador não encontrado na lixeira.');
        this.accessControl.assertCanWriteItem(ctx, rec);
        title = rec.label;
        await this.prisma.mapMarker.delete({ where: { id: rec.id } });
        break;
      }
    }

    await this.record({
      projectId: ctx.projectId,
      worldId: ctx.worldId,
      actorId: ctx.userId,
      action: ActivityAction.DELETE,
      targetType: dto.itemType,
      targetId: dto.itemId,
      targetTitle: title,
      diff: { permanent: true },
    });

    return {
      message: 'Item excluído permanentemente com sucesso.',
      itemType: dto.itemType,
      itemId: dto.itemId,
    };
  }

  // ============================================================================
  // FAVORITOS E RECENTES POR USUÁRIO
  // ============================================================================

  async listFavorites(ctx: ProjectAccessContext, worldId?: string) {
    if (worldId) {
      await this.accessControl.requireWorldAccess(ctx.projectId, worldId, ctx.userId);
    }

    return this.prisma.userFavorite.findMany({
      where: {
        userId: ctx.userId,
        projectId: ctx.projectId,
        ...(worldId ? { worldId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addFavorite(ctx: ProjectAccessContext, dto: ToggleFavoriteOrRecentDto) {
    await this.accessControl.requireWorldAccess(ctx.projectId, dto.worldId, ctx.userId);

    return this.prisma.userFavorite.upsert({
      where: {
        userId_targetType_targetId: {
          userId: ctx.userId,
          targetType: dto.targetType,
          targetId: dto.targetId,
        },
      },
      create: {
        userId: ctx.userId,
        projectId: ctx.projectId,
        worldId: dto.worldId,
        targetType: dto.targetType,
        targetId: dto.targetId,
      },
      update: {},
    });
  }

  async removeFavorite(ctx: ProjectAccessContext, favoriteId: string) {
    await this.prisma.userFavorite.deleteMany({
      where: { id: favoriteId, userId: ctx.userId, projectId: ctx.projectId },
    });
    return { message: 'Removido dos favoritos.' };
  }

  async listRecents(ctx: ProjectAccessContext, worldId?: string) {
    if (worldId) {
      await this.accessControl.requireWorldAccess(ctx.projectId, worldId, ctx.userId);
    }

    return this.prisma.userRecent.findMany({
      where: {
        userId: ctx.userId,
        projectId: ctx.projectId,
        ...(worldId ? { worldId } : {}),
      },
      orderBy: { accessedAt: 'desc' },
      take: 30,
    });
  }

  async touchRecent(ctx: ProjectAccessContext, dto: ToggleFavoriteOrRecentDto) {
    await this.accessControl.requireWorldAccess(ctx.projectId, dto.worldId, ctx.userId);

    return this.prisma.userRecent.upsert({
      where: {
        userId_targetType_targetId: {
          userId: ctx.userId,
          targetType: dto.targetType,
          targetId: dto.targetId,
        },
      },
      create: {
        userId: ctx.userId,
        projectId: ctx.projectId,
        worldId: dto.worldId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        accessedAt: new Date(),
      },
      update: {
        accessedAt: new Date(),
      },
    });
  }

  private mapTrashItem(
    itemType: RestorableItemType,
    id: string,
    title: string,
    deletedAt: Date | null,
    deletedById: string | null,
  ) {
    const expiresAt = deletedAt
      ? new Date(deletedAt.getTime() + this.trashRetentionDays * 24 * 60 * 60 * 1000)
      : null;
    return { itemType, id, title, deletedAt, deletedById, expiresAt };
  }
}
