import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProjectRole, Visibility, WorldType } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AccessControlService } from './access-control.service';

describe('AccessControlService', () => {
  let service: AccessControlService;
  let prisma: {
    projectMember: { findUnique: jest.Mock };
    world: { findFirst: jest.Mock; findUnique: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      projectMember: { findUnique: jest.fn() },
      world: { findFirst: jest.fn(), findUnique: jest.fn() },
    };
    service = new AccessControlService(prisma as unknown as PrismaService);
  });

  describe('Visibilidade PRIVATE (estritamente autor)', () => {
    const privateItem = { visibility: Visibility.PRIVATE, createdById: 'author-1' };

    it('permite leitura e escrita para o próprio autor (EDITOR+)', () => {
      expect(service.canReadItem({ role: ProjectRole.EDITOR, userId: 'author-1' }, privateItem)).toBe(true);
      expect(service.canWriteItem({ role: ProjectRole.EDITOR, userId: 'author-1' }, privateItem)).toBe(true);
    });

    it('bloqueia leitura e escrita mesmo para OWNER se não for o autor (retorna 404 para não vazar)', () => {
      expect(service.canReadItem({ role: ProjectRole.OWNER, userId: 'owner-2' }, privateItem)).toBe(false);
      expect(service.canWriteItem({ role: ProjectRole.OWNER, userId: 'owner-2' }, privateItem)).toBe(false);
      expect(() =>
        service.assertCanReadItem({ role: ProjectRole.OWNER, userId: 'owner-2' }, privateItem),
      ).toThrow(NotFoundException);
    });
  });

  describe('Visibilidade TEAM', () => {
    const teamItem = { visibility: Visibility.TEAM, createdById: 'author-1' };

    it('permite leitura para VIEWER, EDITOR, ADMIN e OWNER, mas bloqueia PLAYER', () => {
      expect(service.canReadItem({ role: ProjectRole.VIEWER, userId: 'u2' }, teamItem)).toBe(true);
      expect(service.canReadItem({ role: ProjectRole.EDITOR, userId: 'u2' }, teamItem)).toBe(true);
      expect(service.canReadItem({ role: ProjectRole.PLAYER, userId: 'u2' }, teamItem)).toBe(false);
      expect(() =>
        service.assertCanReadItem({ role: ProjectRole.PLAYER, userId: 'u2' }, teamItem),
      ).toThrow(ForbiddenException);
    });

    it('permite escrita apenas para EDITOR, ADMIN e OWNER (bloqueia VIEWER e PLAYER)', () => {
      expect(service.canWriteItem({ role: ProjectRole.EDITOR, userId: 'u2' }, teamItem)).toBe(true);
      expect(service.canWriteItem({ role: ProjectRole.VIEWER, userId: 'u2' }, teamItem)).toBe(false);
      expect(service.canWriteItem({ role: ProjectRole.PLAYER, userId: 'u2' }, teamItem)).toBe(false);
    });
  });

  describe('Visibilidade REVEALED', () => {
    const revealedItem = { visibility: Visibility.REVEALED, createdById: 'author-1' };

    it('permite leitura para PLAYER e escrita apenas para EDITOR+', () => {
      expect(service.canReadItem({ role: ProjectRole.PLAYER, userId: 'player-1' }, revealedItem)).toBe(true);
      expect(service.canWriteItem({ role: ProjectRole.PLAYER, userId: 'player-1' }, revealedItem)).toBe(false);
      expect(service.canWriteItem({ role: ProjectRole.EDITOR, userId: 'editor-1' }, revealedItem)).toBe(true);
    });
  });

  describe('Isolamento de mundo e projeto', () => {
    it('lança NotFoundException se worldId não pertence ao projectId informado', async () => {
      prisma.projectMember.findUnique.mockResolvedValue({
        role: ProjectRole.EDITOR,
        project: { deletedAt: null },
      });
      prisma.world.findFirst.mockResolvedValue(null);

      await expect(
        service.requireWorldAccess('proj-1', 'world-de-outro-projeto', 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('retorna WorldAccessContext quando projeto e mundo são válidos', async () => {
      prisma.projectMember.findUnique.mockResolvedValue({
        role: ProjectRole.ADMIN,
        project: { deletedAt: null },
      });
      prisma.world.findFirst.mockResolvedValue({
        id: 'world-1',
        type: WorldType.PLANET,
      });

      const ctx = await service.requireWorldAccess('proj-1', 'world-1', 'user-1', ProjectRole.EDITOR);
      expect(ctx).toEqual({
        projectId: 'proj-1',
        worldId: 'world-1',
        worldType: WorldType.PLANET,
        userId: 'user-1',
        role: ProjectRole.ADMIN,
      });
    });

    it('lança ForbiddenException se papel for inferior ao minRole exigido', async () => {
      prisma.projectMember.findUnique.mockResolvedValue({
        role: ProjectRole.VIEWER,
        project: { deletedAt: null },
      });

      await expect(
        service.requireProjectAccess('proj-1', 'user-1', ProjectRole.EDITOR),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
