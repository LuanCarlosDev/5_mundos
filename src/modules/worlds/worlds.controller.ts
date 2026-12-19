import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { UpdateWorldDto } from './dto/update-world.dto';
import { WorldsService } from './worlds.service';

@ApiTags('Worlds')
@ApiBearerAuth('JWT-auth')
@Controller('projects/:projectId/worlds')
export class WorldsController {
  constructor(private readonly worldsService: WorldsService) {}

  @Get()
  @ApiOperation({ summary: 'Lista os 6 mundos do projeto (1 Universo + 5 Planetas)' })
  async findAll(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.worldsService.findAllByProject(projectId, user.id);
  }

  @Get(':worldId')
  @ApiOperation({ summary: 'Retorna detalhes e calendário customizado de um mundo' })
  async findOne(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('worldId', ParseUUIDPipe) worldId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.worldsService.findOne(projectId, worldId, user.id);
  }

  @Patch(':worldId')
  @ApiOperation({
    summary: 'Atualiza nome, descrição, capa, calendário e configurações do mundo (controle otimista)',
  })
  async update(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('worldId', ParseUUIDPipe) worldId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateWorldDto,
  ) {
    return this.worldsService.update(projectId, worldId, user.id, dto);
  }

  @Get(':worldId/overview')
  @ApiOperation({ summary: 'Visão geral do mundo com contagens e itens recentes' })
  async getOverview(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('worldId', ParseUUIDPipe) worldId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.worldsService.getOverview(projectId, worldId, user.id);
  }
}
