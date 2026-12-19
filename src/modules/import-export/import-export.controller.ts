import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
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
import { ImportExportService } from './import-export.service';

@ApiTags('Import / Export')
@ApiBearerAuth('JWT-auth')
@Controller('projects/:projectId')
export class ImportExportController {
  constructor(private readonly importExportService: ImportExportService) {}

  @UseGuards(ProjectAccessGuard)
  @Get('export')
  @ApiQuery({ name: 'worldId', required: false, description: 'Opcional: exportar apenas 1 mundo' })
  @ApiQuery({ name: 'format', required: false, enum: ['json', 'markdown'] })
  @ApiOperation({ summary: 'Exporta um mundo ou o projeto inteiro em JSON ou Markdown' })
  async exportData(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Query('worldId') worldId?: string,
    @Query('format') format: 'json' | 'markdown' = 'json',
  ) {
    return this.importExportService.exportProjectOrWorld(ctx, {
      worldId,
      format: format === 'markdown' ? 'markdown' : 'json',
    });
  }

  @UseGuards(WorldAccessGuard)
  @Post('worlds/:worldId/import')
  @RequireProjectRole(ProjectRole.ADMIN)
  @ApiOperation({ summary: 'Importa backup JSON (schemaVersion 1.0) para dentro de um mundo' })
  async importIntoWorld(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() payload: Record<string, unknown>,
  ) {
    return this.importExportService.importIntoWorld(ctx, payload);
  }
}
