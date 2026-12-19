import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProjectAccessContext } from '../../common/access-control/access-control.types';
import { CurrentProjectContext } from '../../common/access-control/decorators/access-control.decorators';
import { ProjectAccessGuard } from '../../common/access-control/guards/project-access.guard';
import { GlobalSearchQueryDto } from './dto/search-query.dto';
import { SearchService } from './search.service';

@ApiTags('Search')
@ApiBearerAuth('JWT-auth')
@UseGuards(ProjectAccessGuard)
@Controller('projects/:projectId/search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @ApiOperation({
    summary:
      'Busca full-text (tsvector + pg_trgm) em documentos, entidades, eventos, mapas e marcadores respeitando visibilidade',
  })
  async search(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Query() query: GlobalSearchQueryDto,
  ) {
    return this.searchService.search(ctx, query);
  }
}
