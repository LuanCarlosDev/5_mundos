import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ProjectRole } from '@prisma/client';
import {
  ProjectAccessContext,
  WorldAccessContext,
} from '../../common/access-control/access-control.types';
import {
  CurrentProjectContext,
  CurrentWorldContext,
  RequireProjectRole,
} from '../../common/access-control/decorators/access-control.decorators';
import { ProjectAccessGuard } from '../../common/access-control/guards/project-access.guard';
import { WorldAccessGuard } from '../../common/access-control/guards/world-access.guard';
import { ActivityService } from './activity.service';
import {
  QueryActivityDto,
  RESTORABLE_TYPES,
  RestorableItemType,
  RestoreTrashItemDto,
  ToggleFavoriteOrRecentDto,
} from './dto/activity.dto';

@ApiTags('Activity, Trash, Favorites & Recents')
@ApiBearerAuth('JWT-auth')
@Controller('projects/:projectId')
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @UseGuards(ProjectAccessGuard)
  @Get('activity')
  @ApiOperation({ summary: 'Lista log de atividades do projeto (ou filtrado por mundo)' })
  async listLogs(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Query() query: QueryActivityDto,
  ) {
    return this.activityService.listLogs(ctx, query);
  }

  @UseGuards(ProjectAccessGuard)
  @Get('activity/report')
  @ApiQuery({ name: 'worldId', required: false })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'format', required: false, enum: ['json', 'text'] })
  @ApiOperation({
    summary:
      'Gera breve relatório legível de auditoria (quem fez, quando, o que fez, ID do autor e do alvo)',
  })
  async getAuditReport(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Query('worldId') worldId?: string,
    @Query('limit') limit?: string,
    @Query('format') format: 'json' | 'text' = 'json',
  ) {
    return this.activityService.getAuditReport(ctx, {
      worldId,
      limit: limit ? Number(limit) : undefined,
      format: format === 'text' ? 'text' : 'json',
    });
  }

  @UseGuards(WorldAccessGuard)
  @Get('worlds/:worldId/trash')
  @ApiOperation({ summary: 'Lista itens na lixeira do mundo dentro do prazo de restauração' })
  async listTrash(@CurrentWorldContext() ctx: WorldAccessContext) {
    return this.activityService.listTrash(ctx);
  }

  @UseGuards(WorldAccessGuard)
  @Post('worlds/:worldId/trash/restore')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Restaura um item da lixeira do mundo' })
  async restoreTrash(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: RestoreTrashItemDto,
  ) {
    return this.activityService.restoreTrashItem(ctx, dto);
  }

  @UseGuards(WorldAccessGuard)
  @Delete('worlds/:worldId/trash/:itemType/:itemId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Exclui permanentemente um item da lixeira do mundo' })
  async purgeTrash(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('itemType') itemType: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    if (!RESTORABLE_TYPES.includes(itemType as RestorableItemType)) {
      throw new BadRequestException('Tipo de item da lixeira inválido.');
    }
    return this.activityService.purgeTrashItem(ctx, {
      itemType: itemType as RestorableItemType,
      itemId,
    });
  }

  @UseGuards(ProjectAccessGuard)
  @Get('favorites')
  @ApiQuery({ name: 'worldId', required: false })
  @ApiOperation({ summary: 'Lista favoritos do usuário autenticado no projeto' })
  async listFavorites(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Query('worldId') worldId?: string,
  ) {
    return this.activityService.listFavorites(ctx, worldId);
  }

  @UseGuards(ProjectAccessGuard)
  @Post('favorites')
  @ApiOperation({ summary: 'Adiciona um item aos favoritos do usuário' })
  async addFavorite(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Body() dto: ToggleFavoriteOrRecentDto,
  ) {
    return this.activityService.addFavorite(ctx, dto);
  }

  @UseGuards(ProjectAccessGuard)
  @Delete('favorites/:favoriteId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove um item dos favoritos do usuário' })
  async removeFavorite(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Param('favoriteId', ParseUUIDPipe) favoriteId: string,
  ) {
    return this.activityService.removeFavorite(ctx, favoriteId);
  }

  @UseGuards(ProjectAccessGuard)
  @Get('recents')
  @ApiQuery({ name: 'worldId', required: false })
  @ApiOperation({ summary: 'Lista itens acessados recentemente pelo usuário autenticado' })
  async listRecents(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Query('worldId') worldId?: string,
  ) {
    return this.activityService.listRecents(ctx, worldId);
  }

  @UseGuards(ProjectAccessGuard)
  @Post('recents')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Registra acesso recente a um item pelo usuário' })
  async touchRecent(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Body() dto: ToggleFavoriteOrRecentDto,
  ) {
    return this.activityService.touchRecent(ctx, dto);
  }
}
