import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProjectRole } from '@prisma/client';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import {
  CurrentWorldContext,
  RequireProjectRole,
} from '../../common/access-control/decorators/access-control.decorators';
import { WorldAccessGuard } from '../../common/access-control/guards/world-access.guard';
import { CreateEraDto } from './dto/create-era.dto';
import { CreateEventDto, LinkEventDto } from './dto/create-event.dto';
import { QueryEventsDto } from './dto/query-events.dto';
import { UpdateEraDto } from './dto/update-era.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { TimelineService } from './timeline.service';

@ApiTags('Timeline')
@ApiBearerAuth('JWT-auth')
@UseGuards(WorldAccessGuard)
@Controller('projects/:projectId/worlds/:worldId/timeline')
export class TimelineController {
  constructor(private readonly timelineService: TimelineService) {}

  // ============================================================================
  // ERAS
  // ============================================================================

  @Get('eras')
  @ApiOperation({ summary: 'Lista todas as eras do mundo ordenadas cronologicamente' })
  async listEras(@CurrentWorldContext() ctx: WorldAccessContext) {
    return this.timelineService.listEras(ctx);
  }

  @Post('eras')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria uma nova era na timeline do mundo' })
  async createEra(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateEraDto,
  ) {
    return this.timelineService.createEra(ctx, dto);
  }

  @Patch('eras/:eraId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza uma era (controle otimista via version)' })
  async updateEra(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('eraId', ParseUUIDPipe) eraId: string,
    @Body() dto: UpdateEraDto,
  ) {
    return this.timelineService.updateEra(ctx, eraId, dto);
  }

  @Delete('eras/:eraId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Move uma era para a lixeira (soft delete)' })
  async deleteEra(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('eraId', ParseUUIDPipe) eraId: string,
  ) {
    return this.timelineService.deleteEra(ctx, eraId);
  }

  // ============================================================================
  // EVENTOS
  // ============================================================================

  @Get('events')
  @ApiOperation({
    summary:
      'Consulta eventos por intervalo de anos com filtros, trilhas, paginação por cursor e opção de incluir eventos do Universo',
  })
  async queryEvents(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Query() query: QueryEventsDto,
  ) {
    return this.timelineService.queryEvents(ctx, query);
  }

  @Post('events')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria um evento validando datas no calendário customizado do mundo' })
  async createEvent(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateEventDto,
  ) {
    return this.timelineService.createEvent(ctx, dto);
  }

  @Get('events/:eventId')
  @ApiOperation({ summary: 'Retorna detalhes completos de um evento (participantes, locais, links)' })
  async getEvent(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.timelineService.getEvent(ctx, eventId);
  }

  @Patch('events/:eventId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza um evento (controle otimista via version)' })
  async updateEvent(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateEventDto,
  ) {
    return this.timelineService.updateEvent(ctx, eventId, dto);
  }

  @Delete('events/:eventId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Move um evento para a lixeira (soft delete)' })
  async deleteEvent(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.timelineService.deleteEvent(ctx, eventId);
  }

  // ============================================================================
  // VÍNCULOS ENTRE EVENTOS (PLANETA <-> UNIVERSO)
  // ============================================================================

  @Post('events/:eventId/links')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Vincula um evento a outro do mesmo mundo ou do mundo Universo' })
  async addLink(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: LinkEventDto,
  ) {
    return this.timelineService.addEventLink(ctx, eventId, dto);
  }

  @Delete('events/:eventId/links/:linkId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Remove um vínculo entre eventos' })
  async removeLink(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.timelineService.removeEventLink(ctx, eventId, linkId);
  }
}
