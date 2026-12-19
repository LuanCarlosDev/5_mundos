import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProjectRole, WorldType } from '@prisma/client';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { EnvConfig } from '../../config/env.schema';
import { MailService } from '../../infra/mail/mail.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { ProjectsService } from './projects.service';

describe('ProjectsService', () => {
  let service: ProjectsService;
  let prisma: {
    project: { create: jest.Mock; findFirst: jest.Mock; updateMany: jest.Mock };
    projectMember: {
      findUnique: jest.Mock;
      count: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
      create: jest.Mock;
    };
    projectInvite: { create: jest.Mock; findUnique: jest.Mock; updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let mailService: { sendProjectInvite: jest.Mock };

  const ownerUser: AuthUser = {
    id: 'user-owner',
    email: 'owner@5mundos.com',
    name: 'Mestre',
    cursorColor: '#D97706',
    emailVerifiedAt: new Date(),
  };

  beforeEach(() => {
    prisma = {
      project: {
        create: jest.fn(),
        findFirst: jest.fn(),
        updateMany: jest.fn(),
      },
      projectMember: {
        findUnique: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        create: jest.fn(),
      },
      projectInvite: {
        create: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(async (cb: (tx: typeof prisma) => Promise<unknown>) => cb(prisma)),
    };

    mailService = { sendProjectInvite: jest.fn().mockResolvedValue(undefined) };
    const configService = {
      get: jest.fn((key: keyof EnvConfig) =>
        key === 'APP_URL' ? 'http://localhost:5173' : undefined,
      ),
    } as unknown as ConfigService<EnvConfig, true>;

    service = new ProjectsService(
      prisma as unknown as PrismaService,
      mailService as unknown as MailService,
      configService,
    );
  });

  it('deve criar projeto gerando exatamente 6 mundos (1 UNIVERSE + 5 PLANET)', async () => {
    prisma.project.create.mockImplementation(async ({ data }) => ({
      id: 'proj-1',
      name: data.name,
      slug: data.slug,
      worlds: data.worlds.create,
    }));

    const result = await service.create(ownerUser, {
      name: 'Era dos Dragões',
      universeName: 'Plano Astral',
      planetNames: ['Ignis', 'Aqua', 'Terra', 'Aer', 'Umbra'],
    });

    expect(result.worlds).toHaveLength(6);
    expect(result.worlds.filter((w: { type: WorldType }) => w.type === WorldType.UNIVERSE)).toHaveLength(1);
    expect(result.worlds.filter((w: { type: WorldType }) => w.type === WorldType.PLANET)).toHaveLength(5);
    expect(result.worlds[0].orderIndex).toBe(0);
    expect(result.worlds[0].name).toBe('Plano Astral');
    expect(result.worlds[5].orderIndex).toBe(5);
    expect(result.worlds[5].name).toBe('Umbra');
  });

  it('deve impedir rebaixamento do último OWNER', async () => {
    prisma.projectMember.findUnique
      .mockResolvedValueOnce({ id: 'm1', role: ProjectRole.OWNER })
      .mockResolvedValueOnce({ id: 'm1', role: ProjectRole.OWNER });
    prisma.projectMember.count.mockResolvedValue(1);

    await expect(
      service.updateMemberRole('proj-1', 'user-owner', 'user-owner', {
        role: ProjectRole.ADMIN,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve impedir gerar convite diretamente com papel OWNER', async () => {
    prisma.projectMember.findUnique.mockResolvedValue({ id: 'm1', role: ProjectRole.OWNER });

    await expect(
      service.createInvite('proj-1', ownerUser, { role: ProjectRole.OWNER }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve bloquear aceite de convite nominal por outro e-mail', async () => {
    prisma.projectInvite.findUnique.mockResolvedValue({
      id: 'inv-1',
      projectId: 'proj-1',
      email: 'outro@5mundos.com',
      role: ProjectRole.EDITOR,
      maxUses: 1,
      usedCount: 0,
      expiresAt: new Date(Date.now() + 3600_000),
      revokedAt: null,
      project: { id: 'proj-1', name: 'Teste', slug: 'teste', deletedAt: null },
    });

    await expect(
      service.acceptInvite(ownerUser, { token: 'token-valido-com-mais-de-16-chars' }),
    ).rejects.toThrow(ForbiddenException);
  });
});
