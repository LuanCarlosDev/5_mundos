import { BadRequestException, ConflictException } from '@nestjs/common';
import { ProjectRole, TimelineLinkType, Visibility, WorldType } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import { DEFAULT_WORLD_CALENDAR } from '../../common/utils/calendar.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { TimelineService } from './timeline.service';

describe('TimelineService', () => {
  let service: TimelineService;
  let prisma: {
    world: { findUniqueOrThrow: jest.Mock };
    timelineEra: { findFirst: jest.Mock; updateMany: jest.Mock; create: jest.Mock };
    timelineEvent: { create: jest.Mock; findFirst: jest.Mock };
    timelineEventLink: { create: jest.Mock };
  };
  let accessControl: AccessControlService;

  const planetCtx: WorldAccessContext = {
    projectId: 'proj-1',
    worldId: 'world-planet-1',
    worldType: WorldType.PLANET,
    userId: 'user-editor',
    role: ProjectRole.EDITOR,
  };

  beforeEach(() => {
    prisma = {
      world: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          calendarConfig: DEFAULT_WORLD_CALENDAR,
        }),
      },
      timelineEra: {
        findFirst: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(),
      },
      timelineEvent: {
        create: jest.fn(),
        findFirst: jest.fn(),
      },
      timelineEventLink: {
        create: jest.fn(),
      },
    };
    accessControl = new AccessControlService(prisma as unknown as PrismaService);
    service = new TimelineService(prisma as unknown as PrismaService, accessControl);
  });

  it('deve aceitar anos negativos e mês/dia válidos segundo o calendário customizado', async () => {
    prisma.timelineEvent.create.mockImplementation(async ({ data }) => ({
      id: 'ev-1',
      ...data,
    }));

    const event = await service.createEvent(planetCtx, {
      title: 'Despertar dos Dragões',
      startYear: -2450,
      startMonth: 12,
      startDay: 35, // Mês 12 (Véspera) tem 35 dias no calendário padrão
      track: 'dragoes',
    });

    expect(event.startYear).toBe(-2450);
    expect(event.startDay).toBe(35);
  });

  it('deve rejeitar dia inválido para o mês segundo o calendário do mundo', async () => {
    await expect(
      service.createEvent(planetCtx, {
        title: 'Evento com data impossível',
        startYear: 100,
        startMonth: 1, // Alvorada tem 30 dias
        startDay: 31,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve rejeitar endYear menor que startYear', async () => {
    await expect(
      service.createEvent(planetCtx, {
        title: 'Guerra invertida',
        startYear: 200,
        endYear: 150,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve permitir COSMIC_LINK entre planeta e mundo UNIVERSE do mesmo projeto', async () => {
    prisma.timelineEvent.findFirst
      .mockResolvedValueOnce({
        id: 'ev-planet',
        worldId: 'world-planet-1',
        visibility: Visibility.TEAM,
        createdById: 'user-editor',
      })
      .mockResolvedValueOnce({
        id: 'ev-cosmic',
        worldId: 'world-universe',
        visibility: Visibility.REVEALED,
        createdById: 'user-owner',
        world: { id: 'world-universe', projectId: 'proj-1', type: WorldType.UNIVERSE },
      });

    prisma.timelineEventLink.create.mockResolvedValue({
      id: 'link-1',
      sourceEventId: 'ev-planet',
      targetEventId: 'ev-cosmic',
      linkType: TimelineLinkType.COSMIC_LINK,
    });

    const link = await service.addEventLink(planetCtx, 'ev-planet', {
      targetEventId: 'ev-cosmic',
      linkType: TimelineLinkType.COSMIC_LINK,
    });

    expect(link.linkType).toBe(TimelineLinkType.COSMIC_LINK);
  });

  it('deve bloquear vínculo direto entre dois planetas distintos', async () => {
    prisma.timelineEvent.findFirst
      .mockResolvedValueOnce({
        id: 'ev-planet-1',
        worldId: 'world-planet-1',
        visibility: Visibility.TEAM,
        createdById: 'user-editor',
      })
      .mockResolvedValueOnce({
        id: 'ev-planet-2',
        worldId: 'world-planet-2',
        visibility: Visibility.TEAM,
        createdById: 'user-editor',
        world: { id: 'world-planet-2', projectId: 'proj-1', type: WorldType.PLANET },
      });

    await expect(
      service.addEventLink(planetCtx, 'ev-planet-1', {
        targetEventId: 'ev-planet-2',
        linkType: TimelineLinkType.RELATED,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve lançar 409 Conflict ao atualizar era com version obsoleta', async () => {
    prisma.timelineEra.findFirst
      .mockResolvedValueOnce({
        id: 'era-1',
        worldId: 'world-planet-1',
        startYear: -1000,
        endYear: 0,
        visibility: Visibility.TEAM,
        createdById: 'user-editor',
        version: 2,
      })
      .mockResolvedValueOnce({
        id: 'era-1',
        version: 2,
      });
    prisma.timelineEra.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.updateEra(planetCtx, 'era-1', { version: 1, name: 'Era Antiga' }),
    ).rejects.toThrow(ConflictException);
  });
});
