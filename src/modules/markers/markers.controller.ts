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
import { CreateMarkerDto } from './dto/create-marker.dto';
import { MarkerLinkInputDto } from './dto/marker-link.dto';
import { QueryMarkersDto, ReverseLookupQueryDto } from './dto/query-markers.dto';
import { UpdateMarkerDto } from './dto/update-marker.dto';
import { MarkersService } from './markers.service';

@ApiTags('Markers')
@ApiBearerAuth('JWT-auth')
@UseGuards(WorldAccessGuard)
@Controller('projects/:projectId/worlds/:worldId')
export class MarkersController {
  constructor(private readonly markersService: MarkersService) {}

  @Get('maps/:mapId/markers')
  @ApiOperation({ summary: 'Lista marcadores de um mapa (filtro por camada, tipo, zoom e visibilidade)' })
  async listByMap(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
    @Query() query: QueryMarkersDto,
  ) {
    return this.markersService.listByMap(ctx, mapId, query);
  }

  @Post('maps/:mapId/markers')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria um marcador (PIN, POLYGON ou POLYLINE) com vínculos polimórficos' })
  async createMarker(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
    @Body() dto: CreateMarkerDto,
  ) {
    return this.markersService.createMarker(ctx, mapId, dto);
  }

  @Get('markers/appearances')
  @ApiOperation({
    summary: 'Caminho inverso: lista em quais mapas e marcadores uma entidade/documento/evento aparece',
  })
  async findAppearances(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Query() query: ReverseLookupQueryDto,
  ) {
    return this.markersService.findAppearances(ctx, query.targetType, query.targetId);
  }

  @Get('markers/:markerId')
  @ApiOperation({ summary: 'Retorna detalhes de um marcador, seus vínculos e submapas filhos' })
  async getMarker(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('markerId', ParseUUIDPipe) markerId: string,
  ) {
    return this.markersService.getMarker(ctx, markerId);
  }

  @Patch('markers/:markerId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza um marcador (controle otimista + broadcast realtime)' })
  async updateMarker(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('markerId', ParseUUIDPipe) markerId: string,
    @Body() dto: UpdateMarkerDto,
  ) {
    return this.markersService.updateMarker(ctx, markerId, dto);
  }

  @Delete('markers/:markerId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Move um marcador para a lixeira (soft delete + broadcast realtime)' })
  async deleteMarker(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('markerId', ParseUUIDPipe) markerId: string,
  ) {
    return this.markersService.deleteMarker(ctx, markerId);
  }

  @Post('markers/:markerId/links')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Adiciona um vínculo polimórfico ao marcador' })
  async addLink(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('markerId', ParseUUIDPipe) markerId: string,
    @Body() dto: MarkerLinkInputDto,
  ) {
    return this.markersService.addLink(ctx, markerId, dto);
  }

  @Delete('markers/:markerId/links/:linkId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Remove um vínculo polimórfico do marcador' })
  async removeLink(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('markerId', ParseUUIDPipe) markerId: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.markersService.removeLink(ctx, markerId, linkId);
  }
}
