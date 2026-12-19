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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AcceptInviteDto } from './dto/accept-invite.dto';
import { CreateInviteDto } from './dto/create-invite.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectsService } from './projects.service';

@ApiTags('Projects')
@ApiBearerAuth('JWT-auth')
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Post()
  @ApiOperation({
    summary: 'Cria um projeto e gera automaticamente os 6 mundos (1 Universo + 5 Planetas)',
  })
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateProjectDto) {
    return this.projectsService.create(user, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Lista todos os projetos em que o usuário autenticado participa' })
  async findAll(@CurrentUser() user: AuthUser) {
    return this.projectsService.findAllForUser(user.id);
  }

  @Post('invites/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Aceita um convite para entrar em um projeto' })
  async acceptInvite(@CurrentUser() user: AuthUser, @Body() dto: AcceptInviteDto) {
    return this.projectsService.acceptInvite(user, dto);
  }

  @Get(':projectId')
  @ApiOperation({ summary: 'Retorna detalhes do projeto e seus 6 mundos' })
  async findOne(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.projectsService.findOne(projectId, user.id);
  }

  @Patch(':projectId')
  @ApiOperation({ summary: 'Atualiza dados do projeto (controle otimista via version)' })
  async update(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(projectId, user.id, dto);
  }

  @Delete(':projectId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Move o projeto para a lixeira (apenas OWNER)' })
  async remove(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.projectsService.softDelete(projectId, user.id);
  }

  @Get(':projectId/members')
  @ApiOperation({ summary: 'Lista membros do projeto e seus papéis' })
  async listMembers(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.projectsService.listMembers(projectId, user.id);
  }

  @Patch(':projectId/members/:userId')
  @ApiOperation({ summary: 'Altera o papel de um membro do projeto' })
  async updateMemberRole(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.projectsService.updateMemberRole(projectId, user.id, targetUserId, dto);
  }

  @Delete(':projectId/members/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove um membro do projeto (ou sai do projeto)' })
  async removeMember(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.projectsService.removeMember(projectId, user.id, targetUserId);
  }

  @Post(':projectId/invites')
  @ApiOperation({ summary: 'Cria convite por e-mail ou link compartilhável' })
  async createInvite(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateInviteDto,
  ) {
    return this.projectsService.createInvite(projectId, user, dto);
  }

  @Get(':projectId/invites')
  @ApiOperation({ summary: 'Lista convites ativos do projeto' })
  async listInvites(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.projectsService.listInvites(projectId, user.id);
  }

  @Delete(':projectId/invites/:inviteId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoga um convite ativo' })
  async revokeInvite(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.projectsService.revokeInvite(projectId, inviteId, user.id);
  }
}
