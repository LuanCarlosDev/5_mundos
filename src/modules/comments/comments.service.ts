import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ContentTargetType, ProjectRole, Visibility } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import {
  ProjectAccessContext,
  WorldAccessContext,
} from '../../common/access-control/access-control.types';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { CreateCommentDto, QueryCommentsDto, UpdateCommentDto } from './dto/comment.dto';

const EMAIL_MENTION_REGEX = /@([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;

@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async listComments(ctx: WorldAccessContext, query: QueryCommentsDto) {
    const visibilityWhere = this.accessControl.buildVisibilityWhere(ctx.role, ctx.userId);

    const threads = await this.prisma.comment.findMany({
      where: {
        projectId: ctx.projectId,
        worldId: ctx.worldId,
        targetType: query.targetType,
        targetId: query.targetId,
        parentCommentId: null,
        deletedAt: null,
        ...visibilityWhere,
      },
      include: {
        author: { select: { id: true, name: true, cursorColor: true, avatarFileId: true } },
        mentions: {
          include: {
            mentionedUser: { select: { id: true, name: true, email: true } },
          },
        },
        replies: {
          where: { deletedAt: null, ...visibilityWhere },
          include: {
            author: { select: { id: true, name: true, cursorColor: true, avatarFileId: true } },
            mentions: {
              include: {
                mentionedUser: { select: { id: true, name: true, email: true } },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return threads;
  }

  async createComment(ctx: WorldAccessContext, dto: CreateCommentDto) {
    await this.assertTargetExistsAndReadable(ctx, dto.targetType, dto.targetId);

    if (dto.parentCommentId) {
      const parent = await this.prisma.comment.findFirst({
        where: {
          id: dto.parentCommentId,
          worldId: ctx.worldId,
          targetType: dto.targetType,
          targetId: dto.targetId,
          deletedAt: null,
        },
      });
      if (!parent) {
        throw new BadRequestException('Comentário pai não encontrado para este alvo.');
      }
    }

    // Jogadores só podem criar comentários REVEALED (ou PRIVATE próprio)
    const visibility =
      ctx.role === ProjectRole.PLAYER && dto.visibility === Visibility.TEAM
        ? Visibility.REVEALED
        : (dto.visibility ?? (ctx.role === ProjectRole.PLAYER ? Visibility.REVEALED : Visibility.TEAM));

    // Resolve menções por IDs explícitos e por @email no conteúdo
    const mentionedIds = new Set<string>(dto.mentionedUserIds ?? []);
    const emailMatches = Array.from(dto.content.matchAll(EMAIL_MENTION_REGEX)).map((m) =>
      m[1].toLowerCase(),
    );
    if (emailMatches.length > 0) {
      const usersByEmail = await this.prisma.user.findMany({
        where: { email: { in: emailMatches }, deletedAt: null },
        select: { id: true },
      });
      for (const u of usersByEmail) {
        mentionedIds.add(u.id);
      }
    }
    mentionedIds.delete(ctx.userId);

    let validMentionUserIds: string[] = [];
    if (mentionedIds.size > 0) {
      const members = await this.prisma.projectMember.findMany({
        where: {
          projectId: ctx.projectId,
          userId: { in: Array.from(mentionedIds) },
        },
        select: { userId: true },
      });
      validMentionUserIds = members.map((m) => m.userId);
    }

    const created = await this.prisma.comment.create({
      data: {
        projectId: ctx.projectId,
        worldId: ctx.worldId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        parentCommentId: dto.parentCommentId ?? null,
        authorId: ctx.userId,
        content: dto.content.trim(),
        visibility,
        ...(validMentionUserIds.length
          ? {
              mentions: {
                create: validMentionUserIds.map((mentionedUserId) => ({
                  mentionedUserId,
                })),
              },
            }
          : {}),
      },
      include: {
        author: { select: { id: true, name: true, cursorColor: true, avatarFileId: true } },
        mentions: {
          include: {
            mentionedUser: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    this.realtime.emitWorldEvent({
      worldId: ctx.worldId,
      eventName: 'comment:created',
      payload: {
        targetType: created.targetType,
        targetId: created.targetId,
        comment: created,
      },
      visibility: created.visibility,
      createdById: created.authorId,
    });

    for (const mentionedUserId of validMentionUserIds) {
      this.realtime.emitUserNotification(mentionedUserId, 'mention:created', {
        projectId: ctx.projectId,
        worldId: ctx.worldId,
        commentId: created.id,
        targetType: created.targetType,
        targetId: created.targetId,
        authorName: created.author.name,
        preview: created.content.slice(0, 140),
      });
    }

    return created;
  }

  async updateComment(ctx: WorldAccessContext, commentId: string, dto: UpdateCommentDto) {
    const existing = await this.prisma.comment.findFirst({
      where: { id: commentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Comentário não encontrado.');
    }

    const isAuthor = existing.authorId === ctx.userId;
    const isEditorPlus = this.accessControl.canWriteContent(ctx.role);

    if (dto.content !== undefined && !isAuthor) {
      throw new ForbiddenException('Apenas o autor pode editar o texto do comentário.');
    }
    if (dto.resolved !== undefined && !isAuthor && !isEditorPlus) {
      throw new ForbiddenException('Sem permissão para resolver esta thread.');
    }

    return this.prisma.comment.update({
      where: { id: commentId },
      data: {
        ...(dto.content !== undefined ? { content: dto.content.trim() } : {}),
        ...(dto.resolved !== undefined ? { resolvedAt: dto.resolved ? new Date() : null } : {}),
      },
      include: {
        author: { select: { id: true, name: true, cursorColor: true } },
      },
    });
  }

  async deleteComment(ctx: WorldAccessContext, commentId: string): Promise<{ message: string }> {
    const existing = await this.prisma.comment.findFirst({
      where: { id: commentId, worldId: ctx.worldId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Comentário não encontrado.');
    }

    const canDelete =
      existing.authorId === ctx.userId || this.accessControl.canManageProject(ctx.role);
    if (!canDelete) {
      throw new ForbiddenException('Apenas o autor ou ADMIN/OWNER podem excluir este comentário.');
    }

    await this.prisma.comment.update({
      where: { id: commentId },
      data: { deletedAt: new Date() },
    });

    return { message: 'Comentário removido.' };
  }

  async listMyMentions(ctx: ProjectAccessContext) {
    return this.prisma.commentMention.findMany({
      where: {
        mentionedUserId: ctx.userId,
        comment: { projectId: ctx.projectId, deletedAt: null },
      },
      include: {
        comment: {
          select: {
            id: true,
            worldId: true,
            targetType: true,
            targetId: true,
            content: true,
            createdAt: true,
            author: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markMentionRead(ctx: ProjectAccessContext, mentionId: string) {
    const updated = await this.prisma.commentMention.updateMany({
      where: {
        id: mentionId,
        mentionedUserId: ctx.userId,
        comment: { projectId: ctx.projectId },
      },
      data: { readAt: new Date() },
    });

    if (updated.count === 0) {
      throw new NotFoundException('Menção não encontrada.');
    }
    return { message: 'Menção marcada como lida.' };
  }

  private async assertTargetExistsAndReadable(
    ctx: WorldAccessContext,
    targetType: ContentTargetType,
    targetId: string,
  ): Promise<void> {
    let item: { visibility: Visibility; createdById: string } | null = null;

    switch (targetType) {
      case ContentTargetType.DOCUMENT:
        item = await this.prisma.document.findFirst({
          where: { id: targetId, worldId: ctx.worldId, deletedAt: null },
          select: { visibility: true, createdById: true },
        });
        break;
      case ContentTargetType.ENTITY:
        item = await this.prisma.worldEntity.findFirst({
          where: { id: targetId, worldId: ctx.worldId, deletedAt: null },
          select: { visibility: true, createdById: true },
        });
        break;
      case ContentTargetType.TIMELINE_EVENT:
        item = await this.prisma.timelineEvent.findFirst({
          where: { id: targetId, worldId: ctx.worldId, deletedAt: null },
          select: { visibility: true, createdById: true },
        });
        break;
      case ContentTargetType.MAP:
        item = await this.prisma.worldMap.findFirst({
          where: { id: targetId, worldId: ctx.worldId, deletedAt: null },
          select: { visibility: true, createdById: true },
        });
        break;
      case ContentTargetType.MARKER:
        item = await this.prisma.mapMarker.findFirst({
          where: { id: targetId, worldId: ctx.worldId, deletedAt: null },
          select: { visibility: true, createdById: true },
        });
        break;
    }

    if (!item) {
      throw new NotFoundException('Alvo do comentário não encontrado neste mundo.');
    }
    this.accessControl.assertCanReadItem(ctx, item);
  }
}
