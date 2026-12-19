import { Injectable } from '@nestjs/common';
import { ContentSourceType, ContentTargetType, Visibility } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { ProjectAccessContext } from '../../common/access-control/access-control.types';
import { extractWikiLinksFromTipTap } from '../../common/utils/tiptap.util';
import { PrismaService } from '../../infra/prisma/prisma.service';

@Injectable()
export class BacklinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  /**
   * Extrai [[wiki-links]] (nós wikiLink do TipTap) e sincroniza `content_links`,
   * validando em lote que cada alvo existe dentro do mesmo projeto.
   */
  async syncContentLinks(params: {
    projectId: string;
    sourceWorldId: string;
    sourceType: ContentSourceType;
    sourceId: string;
    content: unknown;
  }): Promise<void> {
    const extracted = extractWikiLinksFromTipTap(params.content);

    await this.prisma.contentLink.deleteMany({
      where: {
        sourceType: params.sourceType,
        sourceId: params.sourceId,
      },
    });

    if (extracted.length === 0) {
      return;
    }

    const docIds = extracted.filter((l) => l.targetType === 'DOCUMENT').map((l) => l.targetId);
    const entityIds = extracted.filter((l) => l.targetType === 'ENTITY').map((l) => l.targetId);
    const eventIds = extracted.filter((l) => l.targetType === 'TIMELINE_EVENT').map((l) => l.targetId);
    const mapIds = extracted.filter((l) => l.targetType === 'MAP').map((l) => l.targetId);
    const markerIds = extracted.filter((l) => l.targetType === 'MARKER').map((l) => l.targetId);

    const [docs, entities, events, maps, markers] = await Promise.all([
      docIds.length
        ? this.prisma.document.findMany({
            where: { id: { in: docIds }, deletedAt: null, world: { projectId: params.projectId } },
            select: { id: true, worldId: true },
          })
        : [],
      entityIds.length
        ? this.prisma.worldEntity.findMany({
            where: { id: { in: entityIds }, deletedAt: null, world: { projectId: params.projectId } },
            select: { id: true, worldId: true },
          })
        : [],
      eventIds.length
        ? this.prisma.timelineEvent.findMany({
            where: { id: { in: eventIds }, deletedAt: null, world: { projectId: params.projectId } },
            select: { id: true, worldId: true },
          })
        : [],
      mapIds.length
        ? this.prisma.worldMap.findMany({
            where: { id: { in: mapIds }, deletedAt: null, world: { projectId: params.projectId } },
            select: { id: true, worldId: true },
          })
        : [],
      markerIds.length
        ? this.prisma.mapMarker.findMany({
            where: { id: { in: markerIds }, deletedAt: null, world: { projectId: params.projectId } },
            select: { id: true, worldId: true },
          })
        : [],
    ]);

    const targetWorldMap = new Map<string, string>();
    for (const d of docs) targetWorldMap.set(`DOCUMENT:${d.id}`, d.worldId);
    for (const e of entities) targetWorldMap.set(`ENTITY:${e.id}`, e.worldId);
    for (const ev of events) targetWorldMap.set(`TIMELINE_EVENT:${ev.id}`, ev.worldId);
    for (const m of maps) targetWorldMap.set(`MAP:${m.id}`, m.worldId);
    for (const mk of markers) targetWorldMap.set(`MARKER:${mk.id}`, mk.worldId);

    const rowsToInsert = extracted
      .map((l) => {
        const targetWorldId = targetWorldMap.get(`${l.targetType}:${l.targetId}`);
        if (!targetWorldId) return null;
        return {
          projectId: params.projectId,
          sourceWorldId: params.sourceWorldId,
          sourceType: params.sourceType,
          sourceId: params.sourceId,
          targetWorldId,
          targetType: l.targetType as ContentTargetType,
          targetId: l.targetId,
          linkText: l.linkText ?? null,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

    if (rowsToInsert.length > 0) {
      await this.prisma.contentLink.createMany({ data: rowsToInsert });
    }
  }

  /**
   * Retorna quem referencia este item (backlinks), carregando metadados em lote (sem N+1)
   * e filtrando estritamente pela visibilidade do leitor.
   */
  async getBacklinks(
    ctx: ProjectAccessContext,
    targetType: ContentTargetType,
    targetId: string,
  ) {
    const links = await this.prisma.contentLink.findMany({
      where: {
        projectId: ctx.projectId,
        targetType,
        targetId,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (links.length === 0) {
      return [];
    }

    const docIds = links
      .filter((l) => l.sourceType === ContentSourceType.DOCUMENT)
      .map((l) => l.sourceId);
    const entityIds = links
      .filter((l) => l.sourceType === ContentSourceType.ENTITY)
      .map((l) => l.sourceId);
    const eventIds = links
      .filter((l) => l.sourceType === ContentSourceType.TIMELINE_EVENT)
      .map((l) => l.sourceId);

    const [docs, entities, events] = await Promise.all([
      docIds.length
        ? this.prisma.document.findMany({
            where: { id: { in: docIds }, deletedAt: null },
            select: {
              id: true,
              worldId: true,
              title: true,
              visibility: true,
              createdById: true,
              world: { select: { name: true, type: true } },
            },
          })
        : [],
      entityIds.length
        ? this.prisma.worldEntity.findMany({
            where: { id: { in: entityIds }, deletedAt: null },
            select: {
              id: true,
              worldId: true,
              name: true,
              entityType: true,
              visibility: true,
              createdById: true,
              world: { select: { name: true, type: true } },
            },
          })
        : [],
      eventIds.length
        ? this.prisma.timelineEvent.findMany({
            where: { id: { in: eventIds }, deletedAt: null },
            select: {
              id: true,
              worldId: true,
              title: true,
              visibility: true,
              createdById: true,
              world: { select: { name: true, type: true } },
            },
          })
        : [],
    ]);

    const sourceMap = new Map<
      string,
      {
        title: string;
        worldId: string;
        worldName: string;
        visibility: Visibility;
        createdById: string;
      }
    >();

    for (const d of docs) {
      sourceMap.set(`DOCUMENT:${d.id}`, {
        title: d.title,
        worldId: d.worldId,
        worldName: d.world.name,
        visibility: d.visibility,
        createdById: d.createdById,
      });
    }
    for (const e of entities) {
      sourceMap.set(`ENTITY:${e.id}`, {
        title: e.name,
        worldId: e.worldId,
        worldName: e.world.name,
        visibility: e.visibility,
        createdById: e.createdById,
      });
    }
    for (const ev of events) {
      sourceMap.set(`TIMELINE_EVENT:${ev.id}`, {
        title: ev.title,
        worldId: ev.worldId,
        worldName: ev.world.name,
        visibility: ev.visibility,
        createdById: ev.createdById,
      });
    }

    return links
      .map((l) => {
        const meta = sourceMap.get(`${l.sourceType}:${l.sourceId}`);
        if (!meta) return null;
        if (!this.accessControl.canReadItem(ctx, meta)) return null;
        return {
          id: l.id,
          sourceType: l.sourceType,
          sourceId: l.sourceId,
          sourceTitle: meta.title,
          sourceWorldId: meta.worldId,
          sourceWorldName: meta.worldName,
          linkText: l.linkText,
          createdAt: l.createdAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }
}
