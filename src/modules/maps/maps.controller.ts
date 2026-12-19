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
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ProjectRole } from '@prisma/client';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import {
  CurrentWorldContext,
  RequireProjectRole,
} from '../../common/access-control/decorators/access-control.decorators';
import { WorldAccessGuard } from '../../common/access-control/guards/world-access.guard';
import { CreateLayerDto } from './dto/create-layer.dto';
import { CreateMapDto } from './dto/create-map.dto';
import { UpdateLayerDto } from './dto/update-layer.dto';
import { UpdateMapDto } from './dto/update-map.dto';
import { MapsService } from './maps.service';

@ApiTags('Maps')
@ApiBearerAuth('JWT-auth')
@UseGuards(WorldAccessGuard)
@Controller('projects/:projectId/worlds/:worldId/maps')
export class MapsController {
  constructor(private readonly mapsService: MapsService) {}

  @Get()
  @ApiOperation({ summary: 'Lista mapas do mundo (opcionalmente filtrando por raiz ou marcador pai)' })
  @ApiQuery({ name: 'parentMarkerId', required: false, description: 'UUID do marcador pai ou "root"' })
  async listMaps(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Query('parentMarkerId') parentMarkerId?: string,
  ) {
    return this.mapsService.listMaps(ctx, parentMarkerId);
  }

  @Post()
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria um mapa e dispara geração assíncrona de thumbnail e tiles' })
  async createMap(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateMapDto,
  ) {
    return this.mapsService.createMap(ctx, dto);
  }

  @Get(':mapId')
  @ApiOperation({ summary: 'Retorna detalhes do mapa, camadas visíveis e URLs de imagem/thumbnail' })
  async getMap(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
  ) {
    return this.mapsService.getMap(ctx, mapId);
  }

  @Patch(':mapId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza dados ou hierarquia do mapa (controle otimista via version)' })
  async updateMap(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
    @Body() dto: UpdateMapDto,
  ) {
    return this.mapsService.updateMap(ctx, mapId, dto);
  }

  @Delete(':mapId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Move o mapa para a lixeira (soft delete)' })
  async deleteMap(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
  ) {
    return this.mapsService.deleteMap(ctx, mapId);
  }

  // ============================================================================
  // CAMADAS DO MAPA
  // ============================================================================

  @Get(':mapId/layers')
  @ApiOperation({ summary: 'Lista camadas do mapa (Política, Rotas, Ruínas, etc.)' })
  async listLayers(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
  ) {
    return this.mapsService.listLayers(ctx, mapId);
  }

  @Post(':mapId/layers')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria uma nova camada no mapa' })
  async createLayer(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
    @Body() dto: CreateLayerDto,
  ) {
    return this.mapsService.createLayer(ctx, mapId, dto);
  }

  @Patch(':mapId/layers/:layerId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza camada do mapa (controle otimista via version)' })
  async updateLayer(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
    @Param('layerId', ParseUUIDPipe) layerId: string,
    @Body() dto: UpdateLayerDto,
  ) {
    return this.mapsService.updateLayer(ctx, mapId, layerId, dto);
  }

  @Delete(':mapId/layers/:layerId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Remove camada do mapa (soft delete)' })
  async deleteLayer(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('mapId', ParseUUIDPipe) mapId: string,
    @Param('layerId', ParseUUIDPipe) layerId: string,
  ) {
    return this.mapsService.deleteLayer(ctx, mapId, layerId);
  }
}
