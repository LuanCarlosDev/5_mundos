import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ProjectRole, WorldType } from '@prisma/client';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { DEFAULT_WORLD_CALENDAR } from '../../common/utils/calendar.util';
import { generateOpaqueToken, sha256Hex } from '../../common/utils/hash.util';
import { throwVersionConflict } from '../../common/utils/optimistic-lock.util';
import { uniqueSlug } from '../../common/utils/slug.util';
import { EnvConfig } from '../../config/env.schema';
import { MailService } from '../../infra/mail/mail.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AcceptInviteDto } from './dto/accept-invite.dto';
import { CreateInviteDto } from './dto/create-invite.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

const DEFAULT_PLANET_NAMES = [
  'Planeta I',
  'Planeta II',
  'Planeta III',
  'Planeta IV',
  'Planeta V',
];

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  async create(user: AuthUser, dto: CreateProjectDto) {
    const slug = uniqueSlug(dto.name);
    const universeName = dto.universeName?.trim() || 'Universo';
    const planetNames = dto.planetNames ?? DEFAULT_PLANET_NAMES;
    const defaultCalendar = DEFAULT_WORLD_CALENDAR as unknown as Prisma.InputJsonValue;

    return this.prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          name: dto.name.trim(),
          slug,
          description: dto.description?.trim() ?? null,
          createdById: user.id,
          members: {
            create: {
              userId: user.id,
              role: ProjectRole.OWNER,
            },
          },
          worlds: {
            create: [
              {
                type: WorldType.UNIVERSE,
                orderIndex: 0,
                name: universeName,
                slug: 'universo',
                description:
                  'História global do universo, cosmogonia, deuses e eventos que afetam todos os planetas.',
                calendarConfig: defaultCalendar,
              },
              ...planetNames.map((planetName, idx) => ({
                type: WorldType.PLANET,
                orderIndex: idx + 1,
                name: planetName.trim(),
                slug: `planeta-${idx + 1}`,
                description: `Mundo planetário ${idx + 1}.`,
                calendarConfig: defaultCalendar,
              })),
            ],
          },
        },
        include: {
          worlds: {
            orderBy: { orderIndex: 'asc' },
          },
          members: {
            include: {
              user: {
                select: { id: true, name: true, email: true, cursorColor: true, avatarFileId: true },
              },
            },
          },
        },
      });

      return project;
    });
  }

  async findAllForUser(userId: string) {
    const memberships = await this.prisma.projectMember.findMany({
      where: {
        userId,
        project: { deletedAt: null },
      },
      include: {
        project: {
          include: {
            _count: {
              select: { members: true, worlds: true },
            },
          },
        },
      },
      orderBy: { joinedAt: 'desc' },
    });

    return memberships.map((m) => ({
      ...m.project,
      myRole: m.role,
    }));
  }

  async findOne(projectId: string, userId: string) {
    const membership = await this.requireMembership(projectId, userId);

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      include: {
        worlds: {
          orderBy: { orderIndex: 'asc' },
        },
        _count: {
          select: { members: true },
        },
      },
    });

    if (!project) {
      throw new NotFoundException('Projeto não encontrado.');
    }

    return {
      ...project,
      myRole: membership.role,
    };
  }

  async update(projectId: string, userId: string, dto: UpdateProjectDto) {
    await this.requireAdminOrOwner(projectId, userId);

    const updated = await this.prisma.project.updateMany({
      where: {
        id: projectId,
        version: dto.version,
        deletedAt: null,
      },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.coverFileId !== undefined ? { coverFileId: dto.coverFileId } : {}),
        ...(dto.settings !== undefined
          ? { settings: dto.settings as Prisma.InputJsonValue }
          : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.project.findFirst({
        where: { id: projectId, deletedAt: null },
      });
      if (!current) {
        throw new NotFoundException('Projeto não encontrado.');
      }
      throwVersionConflict('Project', dto.version, current as unknown as Record<string, unknown>);
    }

    return this.prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      include: { worlds: { orderBy: { orderIndex: 'asc' } } },
    });
  }

  async softDelete(projectId: string, userId: string): Promise<{ message: string }> {
    const membership = await this.requireMembership(projectId, userId);
    if (membership.role !== ProjectRole.OWNER) {
      throw new ForbiddenException('Apenas um OWNER pode excluir o projeto.');
    }

    const result = await this.prisma.project.updateMany({
      where: { id: projectId, deletedAt: null },
      data: { deletedAt: new Date(), deletedById: userId },
    });

    if (result.count === 0) {
      throw new NotFoundException('Projeto não encontrado.');
    }

    return { message: 'Projeto movido para a lixeira.' };
  }

  // ============================================================================
  // MEMBROS E PAPÉIS
  // ============================================================================

  async listMembers(projectId: string, userId: string) {
    await this.requireMembership(projectId, userId);

    return this.prisma.projectMember.findMany({
      where: { projectId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            cursorColor: true,
            avatarFileId: true,
          },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });
  }

  async updateMemberRole(
    projectId: string,
    actorUserId: string,
    targetUserId: string,
    dto: UpdateMemberRoleDto,
  ) {
    const actor = await this.requireAdminOrOwner(projectId, actorUserId);

    const target = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: targetUserId } },
    });
    if (!target) {
      throw new NotFoundException('Membro não encontrado neste projeto.');
    }

    if (actor.role !== ProjectRole.OWNER) {
      if (target.role === ProjectRole.OWNER || dto.role === ProjectRole.OWNER) {
        throw new ForbiddenException('Apenas um OWNER pode atribuir ou alterar o papel de OWNER.');
      }
    }

    if (target.role === ProjectRole.OWNER && dto.role !== ProjectRole.OWNER) {
      const ownersCount = await this.prisma.projectMember.count({
        where: { projectId, role: ProjectRole.OWNER },
      });
      if (ownersCount <= 1) {
        throw new BadRequestException(
          'Não é possível rebaixar o único OWNER do projeto. Promova outro membro primeiro.',
        );
      }
    }

    return this.prisma.projectMember.update({
      where: { id: target.id },
      data: { role: dto.role },
      include: {
        user: {
          select: { id: true, name: true, email: true, cursorColor: true, avatarFileId: true },
        },
      },
    });
  }

  async removeMember(
    projectId: string,
    actorUserId: string,
    targetUserId: string,
  ): Promise<{ message: string }> {
    const actor = await this.requireMembership(projectId, actorUserId);
    const isSelf = actorUserId === targetUserId;

    if (!isSelf && actor.role !== ProjectRole.OWNER && actor.role !== ProjectRole.ADMIN) {
      throw new ForbiddenException('Sem permissão para remover outros membros.');
    }

    const target = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: targetUserId } },
    });
    if (!target) {
      throw new NotFoundException('Membro não encontrado neste projeto.');
    }

    if (!isSelf && actor.role === ProjectRole.ADMIN && target.role === ProjectRole.OWNER) {
      throw new ForbiddenException('Um ADMIN não pode remover um OWNER.');
    }

    if (target.role === ProjectRole.OWNER) {
      const ownersCount = await this.prisma.projectMember.count({
        where: { projectId, role: ProjectRole.OWNER },
      });
      if (ownersCount <= 1) {
        throw new BadRequestException(
          'Não é possível remover o único OWNER do projeto. Transfira a propriedade antes.',
        );
      }
    }

    await this.prisma.projectMember.delete({ where: { id: target.id } });
    return { message: 'Membro removido do projeto.' };
  }

  // ============================================================================
  // CONVITES
  // ============================================================================

  async createInvite(projectId: string, actor: AuthUser, dto: CreateInviteDto) {
    await this.requireAdminOrOwner(projectId, actor.id);

    if (dto.role === ProjectRole.OWNER) {
      throw new BadRequestException('Não é permitido gerar convite diretamente com papel OWNER.');
    }

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!project) {
      throw new NotFoundException('Projeto não encontrado.');
    }

    const rawToken = generateOpaqueToken(24);
    const expiresInHours = dto.expiresInHours ?? 72;
    const normalizedEmail = dto.email ? dto.email.trim().toLowerCase() : null;

    const invite = await this.prisma.projectInvite.create({
      data: {
        projectId,
        email: normalizedEmail,
        role: dto.role,
        tokenHash: sha256Hex(rawToken),
        maxUses: normalizedEmail ? 1 : (dto.maxUses ?? 1),
        expiresAt: new Date(Date.now() + expiresInHours * 60 * 60 * 1000),
        createdById: actor.id,
      },
    });

    if (normalizedEmail) {
      await this.mailService.sendProjectInvite(
        normalizedEmail,
        project.name,
        actor.name,
        rawToken,
      );
    }

    const appUrl = this.configService.get('APP_URL', { infer: true });
    return {
      id: invite.id,
      projectId: invite.projectId,
      email: invite.email,
      role: invite.role,
      maxUses: invite.maxUses,
      usedCount: invite.usedCount,
      expiresAt: invite.expiresAt,
      token: rawToken,
      inviteUrl: `${appUrl}/invites/accept?token=${encodeURIComponent(rawToken)}`,
    };
  }

  async listInvites(projectId: string, userId: string) {
    await this.requireAdminOrOwner(projectId, userId);

    return this.prisma.projectInvite.findMany({
      where: { projectId, revokedAt: null },
      select: {
        id: true,
        projectId: true,
        email: true,
        role: true,
        maxUses: true,
        usedCount: true,
        expiresAt: true,
        createdAt: true,
        createdBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeInvite(
    projectId: string,
    inviteId: string,
    userId: string,
  ): Promise<{ message: string }> {
    await this.requireAdminOrOwner(projectId, userId);

    const updated = await this.prisma.projectInvite.updateMany({
      where: { id: inviteId, projectId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (updated.count === 0) {
      throw new NotFoundException('Convite não encontrado ou já revogado.');
    }

    return { message: 'Convite revogado com sucesso.' };
  }

  async acceptInvite(user: AuthUser, dto: AcceptInviteDto) {
    const tokenHash = sha256Hex(dto.token);
    const invite = await this.prisma.projectInvite.findUnique({
      where: { tokenHash },
      include: {
        project: { select: { id: true, name: true, slug: true, deletedAt: true } },
      },
    });

    if (!invite || invite.project.deletedAt) {
      throw new NotFoundException('Convite inválido.');
    }
    if (invite.revokedAt) {
      throw new BadRequestException('Este convite foi revogado.');
    }
    if (invite.expiresAt <= new Date()) {
      throw new BadRequestException('Este convite expirou.');
    }
    if (invite.usedCount >= invite.maxUses) {
      throw new BadRequestException('Este convite atingiu o limite máximo de usos.');
    }
    if (invite.email && invite.email.toLowerCase() !== user.email.toLowerCase()) {
      throw new ForbiddenException('Este convite foi emitido para outro endereço de e-mail.');
    }

    const existingMember = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: invite.projectId, userId: user.id } },
    });
    if (existingMember) {
      throw new ConflictException('Você já é membro deste projeto.');
    }

    const membership = await this.prisma.$transaction(async (tx) => {
      const updatedInvite = await tx.projectInvite.updateMany({
        where: {
          id: invite.id,
          revokedAt: null,
          usedCount: { lt: invite.maxUses },
        },
        data: { usedCount: { increment: 1 } },
      });

      if (updatedInvite.count === 0) {
        throw new BadRequestException('Este convite não está mais disponível.');
      }

      return tx.projectMember.create({
        data: {
          projectId: invite.projectId,
          userId: user.id,
          role: invite.role,
        },
        include: {
          project: {
            select: { id: true, name: true, slug: true },
          },
        },
      });
    });

    return membership;
  }

  // ============================================================================
  // HELPERS DE ACESSO (expandidos na Fase 5 para AccessControlService central)
  // ============================================================================

  async requireMembership(projectId: string, userId: string) {
    const membership = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
    });
    if (!membership) {
      throw new ForbiddenException('Você não tem acesso a este projeto.');
    }
    return membership;
  }

  private async requireAdminOrOwner(projectId: string, userId: string) {
    const membership = await this.requireMembership(projectId, userId);
    if (membership.role !== ProjectRole.OWNER && membership.role !== ProjectRole.ADMIN) {
      throw new ForbiddenException('Esta operação exige papel OWNER ou ADMIN.');
    }
    return membership;
  }
}
