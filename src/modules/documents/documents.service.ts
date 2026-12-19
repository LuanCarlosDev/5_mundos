import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ContentSourceType,
  ContentTargetType,
  DocumentCategory,
  DocumentStatus,
  Prisma,
  Visibility,
} from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { CursorPage, decodeCursor, encodeCursor } from '../../common/utils/cursor.util';
import { throwVersionConflict } from '../../common/utils/optimistic-lock.util';
import { slugify } from '../../common/utils/slug.util';
import { extractPlainTextFromTipTap } from '../../common/utils/tiptap.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BacklinksService } from './backlinks.service';
import {
  CreateDocumentDto,
  CreateVersionDto,
  QueryDocumentsDto,
  UpdateDocumentDto,
} from './dto/document.dto';
import { CreateFolderDto, UpdateFolderDto } from './dto/folder.dto';

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly backlinks: BacklinksService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // ============================================================================
  // PASTAS HIERÁRQUICAS
  // ============================================================================

  async listFolders(ctx: WorldAccessContext) {
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);
    return this.prisma.documentFolder.findMany({
      where: {
        worldId: ctx.worldId,
        deletedAt: null,
        ...visibilityWhere,
      },
      include: {
        _count: { select: { documents: true, children: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async createFolder(ctx: WorldAccessContext, dto: CreateFolderDto) {
    if (dto.parentId) {
      const parent = await this.prisma.documentFolder.findFirst({
        where: { id: dto.parentId, worldId: ctx.worldId, deletedAt: null },
        select: { id: true },
      });
      if (!parent) {
        throw new BadRequestException('Pasta pai não encontrada neste mundo.');
      }
    }

    return this.prisma.documentFolder.create({
      data: {
        worldId: ctx.worldId,
        parentId: dto.parentId ?? null,
        name: dto.name.trim(),
        sortOrder: dto.sortOrder ?? 0,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
      },
    });
  }

  async updateFolder(ctx: WorldAccessContext, folderId: string, dto: UpdateFolderDto) {
    const existing = await this.prisma.documentFolder.findFirst({
      where: { id: folderId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Pasta não encontrada neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === folderId) {
        throw new BadRequestException('Uma pasta não pode ser pai de si mesma.');
      }
      const parent = await this.prisma.documentFolder.findFirst({
        where: { id: dto.parentId, worldId: ctx.worldId, deletedAt: null },
        select: { id: true },
      });
      if (!parent) {
        throw new BadRequestException('Pasta pai não encontrada neste mundo.');
      }
    }

    const updated = await this.prisma.documentFolder.updateMany({
      where: { id: folderId, worldId: ctx.worldId, version: dto.version, deletedAt: null },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.documentFolder.findFirst({
        where: { id: folderId, worldId: ctx.worldId, deletedAt: null },
      });
      throwVersionConflict('DocumentFolder', dto.version, current as unknown as Record<string, unknown>);
    }

    return this.prisma.documentFolder.findUniqueOrThrow({ where: { id: folderId } });
  }

  async deleteFolder(ctx: WorldAccessContext, folderId: string): Promise<{ message: string }> {
    const existing = await this.prisma.documentFolder.findFirst({
      where: { id: folderId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Pasta não encontrada neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.documentFolder.update({
      where: { id: folderId },
      data: { deletedAt: new Date(), deletedById: ctx.userId },
    });

    return { message: 'Pasta movida para a lixeira.' };
  }

  // ============================================================================
  // DOCUMENTOS
  // ============================================================================

  async listDocuments(
    ctx: WorldAccessContext,
    query: QueryDocumentsDto,
  ): Promise<CursorPage<Record<string, unknown>>> {
    const limit = query.limit ?? 20;
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);

    const andConditions: Prisma.DocumentWhereInput[] = [
      { worldId: ctx.worldId, deletedAt: null },
      visibilityWhere,
    ];

    if (query.folderId === 'root') {
      andConditions.push({ folderId: null });
    } else if (query.folderId) {
      andConditions.push({ folderId: query.folderId });
    }
    if (query.category) {
      andConditions.push({ category: query.category });
    }
    if (query.status) {
      andConditions.push({ status: query.status });
    }
    if (query.tag) {
      andConditions.push({ tags: { has: query.tag } });
    }
    if (query.cursor) {
      const decoded = decodeCursor<{ updatedAt: string; id: string }>(query.cursor);
      const cursorDate = new Date(decoded.updatedAt);
      andConditions.push({
        OR: [
          { updatedAt: { lt: cursorDate } },
          { updatedAt: cursorDate, id: { lt: decoded.id } },
        ],
      });
    }

    const items = await this.prisma.document.findMany({
      where: { AND: andConditions },
      select: {
        id: true,
        worldId: true,
        folderId: true,
        title: true,
        slug: true,
        category: true,
        status: true,
        tags: true,
        visibility: true,
        version: true,
        createdById: true,
        lastEditedById: true,
        createdAt: true,
        updatedAt: true,
        folder: { select: { id: true, name: true } },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;
    const last = pageItems[pageItems.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({ updatedAt: last.updatedAt.toISOString(), id: last.id })
        : null;

    return {
      data: pageItems,
      meta: { nextCursor, hasMore },
    };
  }

  async getDocument(ctx: WorldAccessContext, documentId: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
      include: {
        folder: { select: { id: true, name: true } },
        attachments: {
          include: {
            file: {
              select: {
                id: true,
                originalName: true,
                mimeType: true,
                sizeBytes: true,
                storageKey: true,
              },
            },
          },
        },
        _count: { select: { versions: true } },
      },
    });

    if (!doc) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, doc);

    const [attachmentsWithUrls, backlinks] = await Promise.all([
      Promise.all(
        doc.attachments.map(async (att) => ({
          id: att.id,
          fileId: att.file.id,
          originalName: att.file.originalName,
          mimeType: att.file.mimeType,
          sizeBytes: Number(att.file.sizeBytes),
          downloadUrl: await this.storage.getSignedDownloadUrl(att.file.storageKey),
        })),
      ),
      this.backlinks.getBacklinks(ctx, ContentTargetType.DOCUMENT, doc.id),
    ]);

    return {
      ...doc,
      attachments: attachmentsWithUrls,
      backlinks,
    };
  }

  async createDocument(ctx: WorldAccessContext, dto: CreateDocumentDto) {
    if (dto.folderId) {
      const folder = await this.prisma.documentFolder.findFirst({
        where: { id: dto.folderId, worldId: ctx.worldId, deletedAt: null },
        select: { id: true },
      });
      if (!folder) {
        throw new BadRequestException('folderId não pertence a este mundo.');
      }
    }

    const baseSlug = slugify(dto.title);
    const conflict = await this.prisma.document.findFirst({
      where: { worldId: ctx.worldId, slug: baseSlug, deletedAt: null },
      select: { id: true },
    });
    const slug = conflict ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;

    const contentObj = dto.content ?? { type: 'doc', content: [] };
    const plainText = extractPlainTextFromTipTap(contentObj);
    const tags = Array.from(
      new Set((dto.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)),
    );

    const created = await this.prisma.document.create({
      data: {
        worldId: ctx.worldId,
        folderId: dto.folderId ?? null,
        title: dto.title.trim(),
        slug,
        category: dto.category ?? DocumentCategory.LORE,
        status: dto.status ?? DocumentStatus.DRAFT,
        content: contentObj as unknown as Prisma.InputJsonValue,
        plainText,
        tags,
        visibility: dto.visibility ?? Visibility.TEAM,
        createdById: ctx.userId,
        lastEditedById: ctx.userId,
        versions: {
          create: {
            versionNumber: 1,
            title: dto.title.trim(),
            content: contentObj as unknown as Prisma.InputJsonValue,
            summary: 'Versão inicial',
            createdById: ctx.userId,
          },
        },
      },
    });

    await this.backlinks.syncContentLinks({
      projectId: ctx.projectId,
      sourceWorldId: ctx.worldId,
      sourceType: ContentSourceType.DOCUMENT,
      sourceId: created.id,
      content: contentObj,
    });

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'document:created',
      payload: { documentId: created.id, title: created.title, folderId: created.folderId },
      visibility: created.visibility,
      createdById: created.createdById,
    });

    return created;
  }

  async updateDocument(ctx: WorldAccessContext, documentId: string, dto: UpdateDocumentDto) {
    const existing = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    if (dto.folderId !== undefined && dto.folderId !== null) {
      const folder = await this.prisma.documentFolder.findFirst({
        where: { id: dto.folderId, worldId: ctx.worldId, deletedAt: null },
        select: { id: true },
      });
      if (!folder) {
        throw new BadRequestException('folderId não pertence a este mundo.');
      }
    }

    const plainText =
      dto.content !== undefined ? extractPlainTextFromTipTap(dto.content) : undefined;
    const tags =
      dto.tags !== undefined
        ? Array.from(new Set(dto.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)))
        : undefined;

    const updated = await this.prisma.document.updateMany({
      where: {
        id: documentId,
        worldId: ctx.worldId,
        version: dto.version,
        deletedAt: null,
      },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.folderId !== undefined ? { folderId: dto.folderId } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.content !== undefined
          ? { content: dto.content as unknown as Prisma.InputJsonValue }
          : {}),
        ...(plainText !== undefined ? { plainText } : {}),
        ...(tags !== undefined ? { tags } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        lastEditedById: ctx.userId,
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.document.findFirst({
        where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
      });
      throwVersionConflict('Document', dto.version, current as unknown as Record<string, unknown>);
    }

    if (dto.content !== undefined) {
      await this.backlinks.syncContentLinks({
        projectId: ctx.projectId,
        sourceWorldId: ctx.worldId,
        sourceType: ContentSourceType.DOCUMENT,
        sourceId: documentId,
        content: dto.content,
      });
    }

    if (dto.createVersionSnapshot) {
      await this.createVersion(ctx, documentId, { summary: dto.versionSummary });
    }

    const fresh = await this.getDocument(ctx, documentId);
    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'document:updated',
      payload: { documentId: fresh.id, title: fresh.title, version: fresh.version },
      visibility: fresh.visibility,
      createdById: fresh.createdById,
    });

    return fresh;
  }

  async deleteDocument(ctx: WorldAccessContext, documentId: string): Promise<{ message: string }> {
    const existing = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, existing);

    await this.prisma.document.update({
      where: { id: documentId },
      data: { deletedAt: new Date(), deletedById: ctx.userId },
    });

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'document:deleted',
      payload: { documentId: existing.id },
      visibility: existing.visibility,
      createdById: existing.createdById,
    });

    return { message: 'Documento movido para a lixeira.' };
  }

  // ============================================================================
  // HISTÓRICO DE VERSÕES E RESTAURAÇÃO
  // ============================================================================

  async listVersions(ctx: WorldAccessContext, documentId: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!doc) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, doc);

    return this.prisma.documentVersion.findMany({
      where: { documentId },
      select: {
        id: true,
        documentId: true,
        versionNumber: true,
        title: true,
        summary: true,
        createdAt: true,
        createdBy: { select: { id: true, name: true, cursorColor: true } },
      },
      orderBy: { versionNumber: 'desc' },
    });
  }

  async createVersion(ctx: WorldAccessContext, documentId: string, dto: CreateVersionDto) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
      include: { yjsState: true },
    });
    if (!doc) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, doc);

    const lastVersion = await this.prisma.documentVersion.findFirst({
      where: { documentId },
      orderBy: { versionNumber: 'desc' },
      select: { versionNumber: true },
    });

    const nextNumber = (lastVersion?.versionNumber ?? 0) + 1;

    return this.prisma.documentVersion.create({
      data: {
        documentId,
        versionNumber: nextNumber,
        title: doc.title,
        content: doc.content as Prisma.InputJsonValue,
        yjsState: doc.yjsState?.state ?? null,
        summary: dto.summary?.trim() ?? null,
        createdById: ctx.userId,
      },
    });
  }

  async restoreVersion(ctx: WorldAccessContext, documentId: string, versionId: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!doc) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, doc);

    const targetVersion = await this.prisma.documentVersion.findFirst({
      where: { id: versionId, documentId },
    });
    if (!targetVersion) {
      throw new NotFoundException('Versão não encontrada para este documento.');
    }

    const plainText = extractPlainTextFromTipTap(targetVersion.content);

    await this.prisma.$transaction(async (tx) => {
      await tx.document.update({
        where: { id: documentId },
        data: {
          title: targetVersion.title,
          content: targetVersion.content as Prisma.InputJsonValue,
          plainText,
          lastEditedById: ctx.userId,
          version: { increment: 1 },
        },
      });

      if (targetVersion.yjsState) {
        await tx.documentYjsState.upsert({
          where: { documentId },
          create: { documentId, state: targetVersion.yjsState },
          update: { state: targetVersion.yjsState },
        });
      }

      const last = await tx.documentVersion.findFirst({
        where: { documentId },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });

      await tx.documentVersion.create({
        data: {
          documentId,
          versionNumber: (last?.versionNumber ?? 0) + 1,
          title: targetVersion.title,
          content: targetVersion.content as Prisma.InputJsonValue,
          yjsState: targetVersion.yjsState,
          summary: `Restaurado da versão #${targetVersion.versionNumber}`,
          createdById: ctx.userId,
        },
      });
    });

    await this.backlinks.syncContentLinks({
      projectId: ctx.projectId,
      sourceWorldId: ctx.worldId,
      sourceType: ContentSourceType.DOCUMENT,
      sourceId: documentId,
      content: targetVersion.content,
    });

    const fresh = await this.getDocument(ctx, documentId);
    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'document:restored',
      payload: { documentId, restoredFromVersion: targetVersion.versionNumber },
      visibility: fresh.visibility,
      createdById: fresh.createdById,
    });

    return fresh;
  }

  // ============================================================================
  // ANEXOS E BACKLINKS
  // ============================================================================

  async attachFile(ctx: WorldAccessContext, documentId: string, fileId: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!doc) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, doc);

    const file = await this.prisma.file.findFirst({
      where: { id: fileId, deletedAt: null },
    });
    if (!file || (file.projectId && file.projectId !== ctx.projectId)) {
      throw new BadRequestException('Arquivo não encontrado neste projeto.');
    }

    return this.prisma.documentAttachment.create({
      data: { documentId, fileId },
    });
  }

  async detachFile(
    ctx: WorldAccessContext,
    documentId: string,
    fileId: string,
  ): Promise<{ message: string }> {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!doc) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanWriteItem(ctx, doc);

    await this.prisma.documentAttachment.deleteMany({
      where: { documentId, fileId },
    });
    return { message: 'Anexo removido do documento.' };
  }

  async getBacklinks(ctx: WorldAccessContext, documentId: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!doc) {
      throw new NotFoundException('Documento não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, doc);

    return this.backlinks.getBacklinks(ctx, ContentTargetType.DOCUMENT, documentId);
  }
}
