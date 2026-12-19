import { BadRequestException, ConflictException } from '@nestjs/common';
import { ProjectRole, WorldType } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { WorldsService } from './worlds.service';

describe('WorldsService', () => {
  let service: WorldsService;
  let prisma: {
    world: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      updateMany: jest.Mock;
      findUniqueOrThrow: jest.Mock;
    };
  };
  let accessControl: {
    requireProjectAccess: jest.Mock;
    requireWorldAccess: jest.Mock;
    buildVisibilityWhere: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      world: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        updateMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
    };
    accessControl = {
      requireProjectAccess: jest.fn().mockResolvedValue({
        projectId: 'proj-1',
        userId: 'user-1',
        role: ProjectRole.OWNER,
      }),
      requireWorldAccess: jest.fn().mockResolvedValue({
        projectId: 'proj-1',
        worldId: 'world-1',
        worldType: WorldType.PLANET,
        userId: 'user-1',
        role: ProjectRole.OWNER,
      }),
      buildVisibilityWhere: jest.fn().mockReturnValue({}),
    };

    service = new WorldsService(
      prisma as unknown as PrismaService,
      accessControl as unknown as AccessControlService,
    );
  });

  it('deve rejeitar calendarConfig inválido via Zod', async () => {
    await expect(
      service.update('proj-1', 'world-1', 'user-1', {
        version: 1,
        calendarConfig: { months: [] },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve retornar 409 Conflict quando version estiver desatualizada', async () => {
    prisma.world.updateMany.mockResolvedValue({ count: 0 });
    prisma.world.findFirst.mockResolvedValue({
      id: 'world-1',
      projectId: 'proj-1',
      name: 'Aethelgard',
      version: 3,
    });

    await expect(
      service.update('proj-1', 'world-1', 'user-1', {
        version: 1,
        description: 'Nova descrição',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
