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
import {
  ProjectAccessContext,
  WorldAccessContext,
} from '../../common/access-control/access-control.types';
import {
  CurrentProjectContext,
  CurrentWorldContext,
} from '../../common/access-control/decorators/access-control.decorators';
import { ProjectAccessGuard } from '../../common/access-control/guards/project-access.guard';
import { WorldAccessGuard } from '../../common/access-control/guards/world-access.guard';
import { CommentsService } from './comments.service';
import { CreateCommentDto, QueryCommentsDto, UpdateCommentDto } from './dto/comment.dto';

@ApiTags('Comments & Mentions')
@ApiBearerAuth('JWT-auth')
@Controller('projects/:projectId')
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @UseGuards(WorldAccessGuard)
  @Get('worlds/:worldId/comments')
  @ApiOperation({ summary: 'Lista threads de comentários de um documento/entidade/evento/mapa/marcador' })
  async listComments(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Query() query: QueryCommentsDto,
  ) {
    return this.commentsService.listComments(ctx, query);
  }

  @UseGuards(WorldAccessGuard)
  @Post('worlds/:worldId/comments')
  @ApiOperation({ summary: 'Cria comentário (com suporte a threads e @menções)' })
  async createComment(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateCommentDto,
  ) {
    return this.commentsService.createComment(ctx, dto);
  }

  @UseGuards(WorldAccessGuard)
  @Patch('worlds/:worldId/comments/:commentId')
  @ApiOperation({ summary: 'Edita comentário ou marca thread como resolvida' })
  async updateComment(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.commentsService.updateComment(ctx, commentId, dto);
  }

  @UseGuards(WorldAccessGuard)
  @Delete('worlds/:worldId/comments/:commentId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove comentário (soft delete)' })
  async deleteComment(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ) {
    return this.commentsService.deleteComment(ctx, commentId);
  }

  @UseGuards(ProjectAccessGuard)
  @Get('mentions')
  @ApiOperation({ summary: 'Lista menções (@usuario) recebidas pelo usuário autenticado no projeto' })
  async listMentions(@CurrentProjectContext() ctx: ProjectAccessContext) {
    return this.commentsService.listMyMentions(ctx);
  }

  @UseGuards(ProjectAccessGuard)
  @Patch('mentions/:mentionId/read')
  @ApiOperation({ summary: 'Marca uma menção como lida' })
  async markRead(
    @CurrentProjectContext() ctx: ProjectAccessContext,
    @Param('mentionId', ParseUUIDPipe) mentionId: string,
  ) {
    return this.commentsService.markMentionRead(ctx, mentionId);
  }
}
