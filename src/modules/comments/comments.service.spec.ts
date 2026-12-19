import { ContentTargetType, ProjectRole, Visibility, WorldType } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { CommentsService } from './comments.service';

describe('CommentsService', () => {
  let service: CommentsService;
  let prisma: {
    document: { findFirst: jest.Mock };
    user: { findMany: jest.Mock };
    projectMember: { findMany: jest.Mock };
    comment: { create: jest.Mock };
  };
  let realtime: { emitWorldEvent: jest.Mock; emitUserNotification: jest.Mock };

  const ctx: WorldAccessContext = {
    projectId: 'proj-1',
    worldId: 'world-1',
    worldType: WorldType.PLANET,
    userId: 'user-author',
    role: ProjectRole.EDITOR,
  };

  beforeEach(() => {
    prisma = {
      document: {
        findFirst: jest.fn().mockResolvedValue({
          visibility: Visibility.REVEALED,
          createdById: 'user-author',
        }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([{ id: 'user-mentioned' }]),
      },
      projectMember: {
        findMany: jest.fn().mockResolvedValue([{ userId: 'user-mentioned' }]),
      },
      comment: {
        create: jest.fn().mockResolvedValue({
          id: 'c-1',
          targetType: ContentTargetType.DOCUMENT,
          targetId: 'doc-1',
          content: 'Revisar com @mestre@5mundos.local',
          visibility: Visibility.TEAM,
          authorId: 'user-author',
          author: { id: 'user-author', name: 'Elara' },
          mentions: [],
        }),
      },
    };
    realtime = {
      emitWorldEvent: jest.fn(),
      emitUserNotification: jest.fn(),
    };
    const accessControl = new AccessControlService(prisma as unknown as PrismaService);

    service = new CommentsService(
      prisma as unknown as PrismaService,
      accessControl,
      realtime as unknown as RealtimeGateway,
    );
  });

  it('deve detectar @email, gravar menção e notificar usuário em tempo real', async () => {
    await service.createComment(ctx, {
      targetType: ContentTargetType.DOCUMENT,
      targetId: 'doc-1',
      content: 'Revisar com @mestre@5mundos.local',
    });

    expect(realtime.emitWorldEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'comment:created', worldId: 'world-1' }),
    );
    expect(realtime.emitUserNotification).toHaveBeenCalledWith(
      'user-mentioned',
      'mention:created',
      expect.objectContaining({ commentId: 'c-1' }),
    );
  });
});
