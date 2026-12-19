import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRole, Visibility } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import {
  ProjectAccessContext,
  ROLE_RANK,
  VisibilityOwnedItem,
  WorldAccessContext,
} from './access-control.types';

@Injectable()
export class AccessControlService {
  constructor(private readonly prisma: PrismaService) {}

  hasMinRole(role: ProjectRole, minRole: ProjectRole): boolean {
    return ROLE_RANK[role] >= ROLE_RANK[minRole];
  }

  canWriteContent(role: ProjectRole): boolean {
    return this.hasMinRole(role, ProjectRole.EDITOR);
  }

  canManageProject(role: ProjectRole): boolean {
    return this.hasMinRole(role, ProjectRole.ADMIN);
  }

  /**
   * Regra de leitura por visibilidade:
   * - PRIVATE: estritamente apenas o autor (createdById === userId)
   * - TEAM: OWNER, ADMIN, EDITOR, VIEWER (bloqueado para PLAYER)
   * - REVEALED: todos os membros do projeto (incluindo PLAYER)
   */
  canReadItem(ctx: Pick<ProjectAccessContext, 'role' | 'userId'>, item: VisibilityOwnedItem): boolean {
    if (item.visibility === Visibility.PRIVATE) {
      return item.createdById === ctx.userId;
    }
    if (item.visibility === Visibility.TEAM) {
      return this.hasMinRole(ctx.role, ProjectRole.VIEWER);
    }
    return true; // REVEALED
  }

  /**
   * Lança NotFoundException para itens PRIVATE de terceiros (evita vazar existência)
   * e ForbiddenException para itens TEAM acessados por PLAYER.
   */
  assertCanReadItem(
    ctx: Pick<ProjectAccessContext, 'role' | 'userId'>,
    item: VisibilityOwnedItem,
  ): void {
    if (this.canReadItem(ctx, item)) {
      return;
    }
    if (item.visibility === Visibility.PRIVATE) {
      throw new NotFoundException('Recurso não encontrado.');
    }
    throw new ForbiddenException('Você não tem permissão para visualizar este conteúdo.');
  }

  /**
   * Regra de escrita/exclusão:
   * - Exige papel EDITOR ou superior.
   * - Se item for PRIVATE, somente o próprio autor pode editar/excluir.
   */
  canWriteItem(
    ctx: Pick<ProjectAccessContext, 'role' | 'userId'>,
    item: VisibilityOwnedItem,
  ): boolean {
    if (!this.canWriteContent(ctx.role)) {
      return false;
    }
    if (item.visibility === Visibility.PRIVATE) {
      return item.createdById === ctx.userId;
    }
    return true;
  }

  assertCanWriteItem(
    ctx: Pick<ProjectAccessContext, 'role' | 'userId'>,
    item: VisibilityOwnedItem,
  ): void {
    if (!this.canWriteContent(ctx.role)) {
      throw new ForbiddenException('Esta operação exige papel EDITOR ou superior.');
    }
    if (item.visibility === Visibility.PRIVATE && item.createdById !== ctx.userId) {
      throw new NotFoundException('Recurso não encontrado.');
    }
  }

  /**
   * Filtro Prisma reutilizável para listagens, contagens e consultas por mundo.
   */
  buildVisibilityWhere(role: ProjectRole, userId: string) {
    if (role === ProjectRole.PLAYER) {
      return {
        OR: [
          { visibility: Visibility.REVEALED },
          { visibility: Visibility.PRIVATE, createdById: userId },
        ],
      };
    }

    return {
      OR: [
        { visibility: { in: [Visibility.REVEALED, Visibility.TEAM] } },
        { visibility: Visibility.PRIVATE, createdById: userId },
      ],
    };
  }

  /**
   * Valida associação do usuário ao projeto ativo e papel mínimo opcional.
   */
  async requireProjectAccess(
    projectId: string,
    userId: string,
    minRole?: ProjectRole,
  ): Promise<ProjectAccessContext> {
    const membership = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
      include: {
        project: { select: { deletedAt: true } },
      },
    });

    if (!membership || membership.project.deletedAt !== null) {
      throw new ForbiddenException('Você não tem acesso a este projeto.');
    }

    if (minRole && !this.hasMinRole(membership.role, minRole)) {
      throw new ForbiddenException(`Esta operação exige papel mínimo ${minRole}.`);
    }

    return {
      projectId,
      userId,
      role: membership.role,
    };
  }

  /**
   * Valida acesso ao projeto + pertencimento estrito do mundo ao projeto (isolamento de mundo).
   */
  async requireWorldAccess(
    projectId: string,
    worldId: string,
    userId: string,
    minRole?: ProjectRole,
  ): Promise<WorldAccessContext> {
    const projectCtx = await this.requireProjectAccess(projectId, userId, minRole);

    const world = await this.prisma.world.findFirst({
      where: { id: worldId, projectId },
      select: { id: true, type: true },
    });

    if (!world) {
      throw new NotFoundException('Mundo não encontrado neste projeto.');
    }

    return {
      ...projectCtx,
      worldId: world.id,
      worldType: world.type,
    };
  }

  /**
   * Resolve acesso quando o cliente informa apenas worldId (ex.: WebSocket / Yjs).
   */
  async requireWorldAccessByWorldId(
    worldId: string,
    userId: string,
    minRole?: ProjectRole,
  ): Promise<WorldAccessContext> {
    const world = await this.prisma.world.findUnique({
      where: { id: worldId },
      select: { id: true, projectId: true, type: true },
    });

    if (!world) {
      throw new NotFoundException('Mundo não encontrado.');
    }

    const projectCtx = await this.requireProjectAccess(world.projectId, userId, minRole);

    return {
      ...projectCtx,
      worldId: world.id,
      worldType: world.type,
    };
  }
}
