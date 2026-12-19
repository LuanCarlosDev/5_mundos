import { ContentSourceType, ContentTargetType, ProjectRole, Visibility } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { extractPlainTextFromTipTap, extractWikiLinksFromTipTap } from '../../common/utils/tiptap.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { BacklinksService } from './backlinks.service';

describe('Documents & Backlinks', () => {
  it('extrai plainText e wikiLinks válidos de TipTap JSON', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'A espada foi forjada em ' },
            {
              type: 'wikiLink',
              attrs: {
                targetType: 'ENTITY',
                targetId: '11111111-1111-4111-8111-111111111111',
                label: 'Khaz-Vorr',
              },
            },
          ],
        },
      ],
    };

    expect(extractPlainTextFromTipTap(doc)).toBe('A espada foi forjada em');
    expect(extractWikiLinksFromTipTap(doc)).toEqual([
      {
        targetType: 'ENTITY',
        targetId: '11111111-1111-4111-8111-111111111111',
        linkText: 'Khaz-Vorr',
      },
    ]);
  });

  it('filtra backlinks respeitando visibilidade do leitor (PLAYER não vê origem TEAM)', async () => {
    const prisma = {
      contentLink: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'cl-1',
            sourceType: ContentSourceType.DOCUMENT,
            sourceId: 'doc-public',
            linkText: 'Reino Norte',
            createdAt: new Date(),
          },
          {
            id: 'cl-2',
            sourceType: ContentSourceType.DOCUMENT,
            sourceId: 'doc-secret',
            linkText: 'Segredo do Mestre',
            createdAt: new Date(),
          },
        ]),
      },
      document: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'doc-public',
            worldId: 'world-1',
            title: 'Crônica Pública',
            visibility: Visibility.REVEALED,
            createdById: 'author-1',
            world: { name: 'Aethelgard', type: 'PLANET' },
          },
          {
            id: 'doc-secret',
            worldId: 'world-1',
            title: 'Notas Secretas do Mestre',
            visibility: Visibility.TEAM,
            createdById: 'author-1',
            world: { name: 'Aethelgard', type: 'PLANET' },
          },
        ]),
      },
      worldEntity: { findMany: jest.fn().mockResolvedValue([]) },
      timelineEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const accessControl = new AccessControlService(prisma as unknown as PrismaService);
    const backlinksService = new BacklinksService(
      prisma as unknown as PrismaService,
      accessControl,
    );

    const results = await backlinksService.getBacklinks(
      { projectId: 'proj-1', userId: 'player-1', role: ProjectRole.PLAYER },
      ContentTargetType.DOCUMENT,
      'doc-target',
    );

    expect(results).toHaveLength(1);
    expect(results[0].sourceTitle).toBe('Crônica Pública');
  });
});
