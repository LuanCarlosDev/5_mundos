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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { EntityType, ProjectRole } from '@prisma/client';
import { WorldAccessContext } from '../../common/access-control/access-control.types';
import {
  CurrentWorldContext,
  RequireProjectRole,
} from '../../common/access-control/decorators/access-control.decorators';
import { WorldAccessGuard } from '../../common/access-control/guards/world-access.guard';
import { CreateEntityDto, QueryEntitiesDto, UpdateEntityDto } from './dto/entity.dto';
import {
  CreateRelationshipDto,
  QueryGraphDto,
  UpsertEntitySchemaDto,
} from './dto/relationship.dto';
import { EntitiesService } from './entities.service';

@ApiTags('Entities & Characters')
@ApiBearerAuth('JWT-auth')
@UseGuards(WorldAccessGuard)
@Controller('projects/:projectId/worlds/:worldId')
export class EntitiesController {
  constructor(private readonly entitiesService: EntitiesService) {}

  // ============================================================================
  // ATALHO ERGONÔMICO PARA PERSONAGENS
  // ============================================================================

  @Get('characters')
  @ApiOperation({ summary: 'Lista personagens (entityType = CHARACTER) do mundo' })
  async listCharacters(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Query() query: QueryEntitiesDto,
  ) {
    return this.entitiesService.listEntities(ctx, {
      ...query,
      entityType: EntityType.CHARACTER,
    });
  }

  @Post('characters')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria um personagem no mundo' })
  async createCharacter(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateEntityDto,
  ) {
    return this.entitiesService.createEntity(ctx, {
      ...dto,
      entityType: EntityType.CHARACTER,
    });
  }

  // ============================================================================
  // ENTIDADES GENÉRICAS (CASAS, FACÇÕES, RAÇAS, CRIATURAS, LOCAIS, ITENS, DEUSES)
  // ============================================================================

  @Get('entities')
  @ApiOperation({ summary: 'Lista entidades do mundo com filtro por tipo, tag, busca e cursor' })
  async listEntities(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Query() query: QueryEntitiesDto,
  ) {
    return this.entitiesService.listEntities(ctx, query);
  }

  @Post('entities')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria qualquer entidade (Personagem, Casa, Facção, Dragão, Item, Deus, etc.)' })
  async createEntity(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateEntityDto,
  ) {
    return this.entitiesService.createEntity(ctx, dto);
  }

  @Get('entities/:entityId')
  @ApiOperation({ summary: 'Retorna detalhes da entidade, relacionamentos visíveis e backlinks' })
  async getEntity(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('entityId', ParseUUIDPipe) entityId: string,
  ) {
    return this.entitiesService.getEntity(ctx, entityId);
  }

  @Patch('entities/:entityId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza entidade (controle otimista via version + broadcast realtime)' })
  async updateEntity(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('entityId', ParseUUIDPipe) entityId: string,
    @Body() dto: UpdateEntityDto,
  ) {
    return this.entitiesService.updateEntity(ctx, entityId, dto);
  }

  @Delete('entities/:entityId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Move entidade para a lixeira (soft delete)' })
  async deleteEntity(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('entityId', ParseUUIDPipe) entityId: string,
  ) {
    return this.entitiesService.deleteEntity(ctx, entityId);
  }

  // ============================================================================
  // RELACIONAMENTOS, ÁRVORE GENEALÓGICA E BACKLINKS
  // ============================================================================

  @Post('entities/:entityId/relationships')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria relacionamento entre entidades (pai, mãe, cônjuge, aliado, casa, etc.)' })
  async createRelationship(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('entityId', ParseUUIDPipe) entityId: string,
    @Body() dto: CreateRelationshipDto,
  ) {
    return this.entitiesService.createRelationship(ctx, entityId, dto);
  }

  @Delete('entities/:entityId/relationships/:relationshipId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Remove um relacionamento entre entidades' })
  async deleteRelationship(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('entityId', ParseUUIDPipe) entityId: string,
    @Param('relationshipId', ParseUUIDPipe) relationshipId: string,
  ) {
    return this.entitiesService.deleteRelationship(ctx, entityId, relationshipId);
  }

  @Get('entities/:entityId/graph')
  @ApiOperation({
    summary: 'Retorna grafo de relações ou árvore genealógica (?familyOnly=true&depth=3)',
  })
  async getGraph(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('entityId', ParseUUIDPipe) entityId: string,
    @Query() query: QueryGraphDto,
  ) {
    return this.entitiesService.getRelationshipGraph(ctx, entityId, query);
  }

  @Get('entities/:entityId/backlinks')
  @ApiOperation({ summary: 'Lista documentos/entidades que referenciam esta entidade' })
  async getBacklinks(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('entityId', ParseUUIDPipe) entityId: string,
  ) {
    return this.entitiesService.getBacklinks(ctx, entityId);
  }

  // ============================================================================
  // TEMPLATES DE CAMPOS CUSTOMIZADOS
  // ============================================================================

  @Get('entity-schemas')
  @ApiOperation({ summary: 'Lista templates de atributos customizados por tipo de entidade' })
  async listSchemas(@CurrentWorldContext() ctx: WorldAccessContext) {
    return this.entitiesService.listSchemas(ctx);
  }

  @Put('entity-schemas')
  @RequireProjectRole(ProjectRole.ADMIN)
  @ApiOperation({ summary: 'Cria ou atualiza template de campos customizados para um tipo de entidade' })
  async upsertSchema(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: UpsertEntitySchemaDto,
  ) {
    return this.entitiesService.upsertSchema(ctx, dto);
  }
}
