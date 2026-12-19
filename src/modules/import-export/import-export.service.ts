import { BadRequestException, Injectable } from '@nestjs/common';
import {
  ActivityAction,
  DocumentCategory,
  DocumentStatus,
  EntityType,
  Prisma,
  ProjectRole,
  RelationshipType,
  TimelineEventType,
  Visibility,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { AccessControlService } from '../../common/access-control/access-control.service';
import {
  ProjectAccessContext,
  WorldAccessContext,
} from '../../common/access-control/access-control.types';
import { slugify } from '../../common/utils/slug.util';
import { extractPlainTextFromTipTap } from '../../common/utils/tiptap.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';
import { tiptapToMarkdown } from './tiptap-markdown.util';

const worldImportPayloadSchema = z.object({
  schemaVersion: z.literal('1.0'),
  world: z.object({
    timelineEras: z
      .array(
        z.object({
          id: z.string().optional(),
          name: z.string().min(1).max(150),
          description: z.string().nullable().optional(),
          startYear: z.number().int(),
          endYear: z.number().int().nullable().optional(),
          color: z.string().max(7).optional(),
          sortOrder: z.number().int().optional(),
          visibility: z.nativeEnum(Visibility).optional(),
        }),
      )
      .default([]),
    timelineEvents: z
      .array(
        z.object({
          id: z.string().optional(),
          eraId: z.string().nullable().optional(),
          title: z.string().min(1).max(200),
          summary: z.string().nullable().optional(),
          description: z.record(z.unknown()).nullable().optional(),
          eventType: z.nativeEnum(TimelineEventType).optional(),
          importance: z.number().int().min(1).max(5).optional(),
          startYear: z.number().int(),
          startMonth: z.number().int().nullable().optional(),
          startDay: z.number().int().nullable().optional(),
          endYear: z.number().int().nullable().optional(),
          endMonth: z.number().int().nullable().optional(),
          endDay: z.number().int().nullable().optional(),
          track: z.string().max(80).optional(),
          tags: z.array(z.string()).optional(),
          visibility: z.nativeEnum(Visibility).optional(),
        }),
      )
      .default([]),
    documentFolders: z
      .array(
        z.object({
          id: z.string().optional(),
          parentId: z.string().nullable().optional(),
          name: z.string().min(1).max(150),
          sortOrder: z.number().int().optional(),
          visibility: z.nativeEnum(Visibility).optional(),
        }),
      )
      .default([]),
    documents: z
      .array(
        z.object({
          id: z.string().optional(),
          folderId: z.string().nullable().optional(),
          title: z.string().min(1).max(200),
          category: z.nativeEnum(DocumentCategory).optional(),
          status: z.nativeEnum(DocumentStatus).optional(),
          content: z.record(z.unknown()).default({ type: 'doc', content: [] }),
          tags: z.array(z.string()).optional(),
          visibility: z.nativeEnum(Visibility).optional(),
        }),
      )
      .default([]),
    entities: z
      .array(
        z.object({
          id: z.string().optional(),
          entityType: z.nativeEnum(EntityType),
          customTypeName: z.string().nullable().optional(),
          name: z.string().min(1).max(180),
          aliases: z.array(z.string()).optional(),
          titles: z.array(z.string()).optional(),
          summary: z.string().nullable().optional(),
          description: z.record(z.unknown()).nullable().optional(),
          birthYear: z.number().int().nullable().optional(),
          deathYear: z.number().int().nullable().optional(),
          attributes: z.record(z.unknown()).optional(),
          tags: z.array(z.string()).optional(),
          visibility: z.nativeEnum(Visibility).optional(),
        }),
      )
      .default([]),
    relationships: z
      .array(
        z.object({
          sourceEntityId: z.string(),
          targetEntityId: z.string(),
          relationshipType: z.nativeEnum(RelationshipType),
          customLabel: z.string().nullable().optional(),
          isBidirectional: z.boolean().optional(),
          startYear: z.number().int().nullable().optional(),
          endYear: z.number().int().nullable().optional(),
          notes: z.string().nullable().optional(),
          visibility: z.nativeEnum(Visibility).optional(),
        }),
      )
      .default([]),
  }),
});

@Injectable()
export class ImportExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly activity: ActivityService,
  ) {}

  async exportProjectOrWorld(
    ctx: ProjectAccessContext,
    options: { worldId?: string; format: 'json' | 'markdown' },
  ) {
    if (options.worldId) {
      await this.accessControl.requireWorldAccess(
        ctx.projectId,
        options.worldId,
        ctx.userId,
        ProjectRole.EDITOR,
      );
    } else if (!this.accessControl.canManageProject(ctx.role)) {
      throw new BadRequestException('Exportar o projeto inteiro exige papel ADMIN ou OWNER.');
    }

    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);
    const project = await this.prisma.project.findUniqueOrThrow({
      where: { id: ctx.projectId },
      select: { id: true, name: true, slug: true, description: true, settings: true },
    });

    const worlds = await this.prisma.world.findMany({
      where: {
        projectId: ctx.projectId,
        ...(options.worldId ? { id: options.worldId } : {}),
      },
      orderBy: { orderIndex: 'asc' },
    });

    const exportedWorlds = await Promise.all(
      worlds.map(async (world) => {
        const baseWhere = { worldId: world.id, deletedAt: null, ...visibilityWhere };
        const [
          timelineEras,
          timelineEvents,
          documentFolders,
          documents,
          entities,
          relationships,
          maps,
          markers,
        ] = await Promise.all([
          this.prisma.timelineEra.findMany({ where: baseWhere, orderBy: { startYear: 'asc' } }),
          this.prisma.timelineEvent.findMany({ where: baseWhere, orderBy: { startYear: 'asc' } }),
          this.prisma.documentFolder.findMany({ where: baseWhere, orderBy: { sortOrder: 'asc' } }),
          this.prisma.document.findMany({ where: baseWhere, orderBy: { title: 'asc' } }),
          this.prisma.worldEntity.findMany({ where: baseWhere, orderBy: { name: 'asc' } }),
          this.prisma.entityRelationship.findMany({ where: baseWhere }),
          this.prisma.worldMap.findMany({
            where: baseWhere,
            include: { layers: { where: { deletedAt: null } } },
          }),
          this.prisma.mapMarker.findMany({
            where: baseWhere,
            include: { links: true },
          }),
        ]);

        return {
          world,
          timelineEras,
          timelineEvents,
          documentFolders,
          documents,
          entities,
          relationships,
          maps,
          markers,
        };
      }),
    );

    await this.activity.record({
      projectId: ctx.projectId,
      worldId: options.worldId ?? null,
      actorId: ctx.userId,
      action: ActivityAction.EXPORT,
      targetType: options.worldId ? 'WORLD' : 'PROJECT',
      targetId: options.worldId ?? ctx.projectId,
      targetTitle: `${project.name} (${options.format})`,
    });

    if (options.format === 'markdown') {
      const files = exportedWorlds.flatMap((ew) =>
        ew.documents.map((doc) => {
          const frontmatter = [
            '---',
            `title: "${doc.title.replace(/"/g, '\\"')}"`,
            `world: "${ew.world.name.replace(/"/g, '\\"')}"`,
            `category: ${doc.category}`,
            `status: ${doc.status}`,
            `visibility: ${doc.visibility}`,
            `tags: [${doc.tags.map((t) => `"${t}"`).join(', ')}]`,
            '---',
            '',
          ].join('\n');
          const body = tiptapToMarkdown(doc.content);
          return {
            worldSlug: ew.world.slug,
            path: `${ew.world.slug}/${doc.slug}.md`,
            title: doc.title,
            markdown: `${frontmatter}${body}\n`,
          };
        }),
      );

      return {
        schemaVersion: '1.0',
        format: 'markdown',
        exportedAt: new Date().toISOString(),
        project: { id: project.id, name: project.name },
        files,
      };
    }

    return {
      schemaVersion: '1.0',
      format: 'json',
      exportedAt: new Date().toISOString(),
      project,
      worlds: exportedWorlds,
    };
  }

  async importIntoWorld(ctx: WorldAccessContext, rawPayload: unknown) {
    const parsed = worldImportPayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      throw new BadRequestException(`Payload de importação inválido: ${details}`);
    }

    const data = parsed.data.world;
    const eraIdMap = new Map<string, string>();
    const folderIdMap = new Map<string, string>();
    const entityIdMap = new Map<string, string>();

    const summary = await this.prisma.$transaction(async (tx) => {
      for (const era of data.timelineEras) {
        const newId = randomUUID();
        if (era.id) eraIdMap.set(era.id, newId);
        await tx.timelineEra.create({
          data: {
            id: newId,
            worldId: ctx.worldId,
            name: era.name,
            description: era.description ?? null,
            startYear: era.startYear,
            endYear: era.endYear ?? null,
            color: era.color ?? '#D97706',
            sortOrder: era.sortOrder ?? 0,
            visibility: era.visibility ?? Visibility.TEAM,
            createdById: ctx.userId,
          },
        });
      }

      for (const ev of data.timelineEvents) {
        const plainText = ev.description ? extractPlainTextFromTipTap(ev.description) : '';
        await tx.timelineEvent.create({
          data: {
            worldId: ctx.worldId,
            eraId: ev.eraId ? (eraIdMap.get(ev.eraId) ?? null) : null,
            title: ev.title,
            summary: ev.summary ?? null,
            description: ev.description
              ? (ev.description as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            plainText,
            eventType: ev.eventType ?? TimelineEventType.CUSTOM,
            importance: ev.importance ?? 3,
            startYear: ev.startYear,
            startMonth: ev.startMonth ?? null,
            startDay: ev.startDay ?? null,
            endYear: ev.endYear ?? null,
            endMonth: ev.endMonth ?? null,
            endDay: ev.endDay ?? null,
            track: ev.track ?? 'main',
            tags: ev.tags ?? [],
            visibility: ev.visibility ?? Visibility.TEAM,
            createdById: ctx.userId,
          },
        });
      }

      // 1ª passada de pastas (cria sem parentId), 2ª passada liga parentId remapeado
      for (const folder of data.documentFolders) {
        const newId = randomUUID();
        if (folder.id) folderIdMap.set(folder.id, newId);
        await tx.documentFolder.create({
          data: {
            id: newId,
            worldId: ctx.worldId,
            name: folder.name,
            sortOrder: folder.sortOrder ?? 0,
            visibility: folder.visibility ?? Visibility.TEAM,
            createdById: ctx.userId,
          },
        });
      }
      for (const folder of data.documentFolders) {
        if (folder.id && folder.parentId) {
          const newId = folderIdMap.get(folder.id);
          const newParentId = folderIdMap.get(folder.parentId);
          if (newId && newParentId) {
            await tx.documentFolder.update({
              where: { id: newId },
              data: { parentId: newParentId },
            });
          }
        }
      }

      for (const doc of data.documents) {
        const plainText = extractPlainTextFromTipTap(doc.content);
        const slug = `${slugify(doc.title)}-${randomUUID().slice(0, 6)}`;
        await tx.document.create({
          data: {
            worldId: ctx.worldId,
            folderId: doc.folderId ? (folderIdMap.get(doc.folderId) ?? null) : null,
            title: doc.title,
            slug,
            category: doc.category ?? DocumentCategory.LORE,
            status: doc.status ?? DocumentStatus.DRAFT,
            content: doc.content as Prisma.InputJsonValue,
            plainText,
            tags: doc.tags ?? [],
            visibility: doc.visibility ?? Visibility.TEAM,
            createdById: ctx.userId,
            lastEditedById: ctx.userId,
          },
        });
      }

      for (const ent of data.entities) {
        const newId = randomUUID();
        if (ent.id) entityIdMap.set(ent.id, newId);
        const plainText = ent.description ? extractPlainTextFromTipTap(ent.description) : '';
        await tx.worldEntity.create({
          data: {
            id: newId,
            worldId: ctx.worldId,
            entityType: ent.entityType,
            customTypeName: ent.customTypeName ?? null,
            name: ent.name,
            aliases: ent.aliases ?? [],
            titles: ent.titles ?? [],
            summary: ent.summary ?? null,
            description: ent.description
              ? (ent.description as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            plainText,
            birthYear: ent.birthYear ?? null,
            deathYear: ent.deathYear ?? null,
            attributes: (ent.attributes ?? {}) as Prisma.InputJsonValue,
            tags: ent.tags ?? [],
            visibility: ent.visibility ?? Visibility.TEAM,
            createdById: ctx.userId,
          },
        });
      }

      let importedRelationships = 0;
      for (const rel of data.relationships) {
        const src = entityIdMap.get(rel.sourceEntityId);
        const dst = entityIdMap.get(rel.targetEntityId);
        if (src && dst && src !== dst) {
          await tx.entityRelationship.create({
            data: {
              worldId: ctx.worldId,
              sourceEntityId: src,
              targetEntityId: dst,
              relationshipType: rel.relationshipType,
              customLabel: rel.customLabel ?? null,
              isBidirectional: rel.isBidirectional ?? false,
              startYear: rel.startYear ?? null,
              endYear: rel.endYear ?? null,
              notes: rel.notes ?? null,
              visibility: rel.visibility ?? Visibility.TEAM,
              createdById: ctx.userId,
            },
          });
          importedRelationships++;
        }
      }

      return {
        timelineEras: data.timelineEras.length,
        timelineEvents: data.timelineEvents.length,
        documentFolders: data.documentFolders.length,
        documents: data.documents.length,
        entities: data.entities.length,
        relationships: importedRelationships,
      };
    });

    await this.activity.record({
      projectId: ctx.projectId,
      worldId: ctx.worldId,
      actorId: ctx.userId,
      action: ActivityAction.IMPORT,
      targetType: 'WORLD',
      targetId: ctx.worldId,
      diff: summary,
    });

    return {
      message: 'Importação concluída com sucesso.',
      imported: summary,
    };
  }
}
