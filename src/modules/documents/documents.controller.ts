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
import { DocumentsService } from './documents.service';
import {
  AttachFileDto,
  CreateDocumentDto,
  CreateVersionDto,
  QueryDocumentsDto,
  UpdateDocumentDto,
} from './dto/document.dto';
import { CreateFolderDto, UpdateFolderDto } from './dto/folder.dto';

@ApiTags('Documents')
@ApiBearerAuth('JWT-auth')
@UseGuards(WorldAccessGuard)
@Controller('projects/:projectId/worlds/:worldId')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  // ============================================================================
  // PASTAS
  // ============================================================================

  @Get('folders')
  @ApiOperation({ summary: 'Lista pastas hierárquicas de documentos do mundo' })
  async listFolders(@CurrentWorldContext() ctx: WorldAccessContext) {
    return this.documentsService.listFolders(ctx);
  }

  @Post('folders')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria uma pasta de documentos' })
  async createFolder(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateFolderDto,
  ) {
    return this.documentsService.createFolder(ctx, dto);
  }

  @Patch('folders/:folderId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza pasta (controle otimista via version)' })
  async updateFolder(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('folderId', ParseUUIDPipe) folderId: string,
    @Body() dto: UpdateFolderDto,
  ) {
    return this.documentsService.updateFolder(ctx, folderId, dto);
  }

  @Delete('folders/:folderId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Move a pasta para a lixeira (soft delete)' })
  async deleteFolder(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('folderId', ParseUUIDPipe) folderId: string,
  ) {
    return this.documentsService.deleteFolder(ctx, folderId);
  }

  // ============================================================================
  // DOCUMENTOS
  // ============================================================================

  @Get('documents')
  @ApiOperation({ summary: 'Lista documentos do mundo com filtros e paginação por cursor' })
  async listDocuments(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Query() query: QueryDocumentsDto,
  ) {
    return this.documentsService.listDocuments(ctx, query);
  }

  @Post('documents')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Cria documento TipTap/ProseMirror, versão v1 e sincroniza backlinks' })
  async createDocument(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Body() dto: CreateDocumentDto,
  ) {
    return this.documentsService.createDocument(ctx, dto);
  }

  @Get('documents/:documentId')
  @ApiOperation({ summary: 'Retorna documento completo com anexos e backlinks' })
  async getDocument(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return this.documentsService.getDocument(ctx, documentId);
  }

  @Patch('documents/:documentId')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Atualiza documento, sincroniza backlinks e opcionalmente cria snapshot' })
  async updateDocument(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: UpdateDocumentDto,
  ) {
    return this.documentsService.updateDocument(ctx, documentId, dto);
  }

  @Delete('documents/:documentId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Move documento para a lixeira (soft delete)' })
  async deleteDocument(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return this.documentsService.deleteDocument(ctx, documentId);
  }

  // ============================================================================
  // VERSÕES, RESTAURAÇÃO, ANEXOS E BACKLINKS
  // ============================================================================

  @Get('documents/:documentId/versions')
  @ApiOperation({ summary: 'Lista histórico de versões do documento' })
  async listVersions(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return this.documentsService.listVersions(ctx, documentId);
  }

  @Post('documents/:documentId/versions')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Salva snapshot manual de versão do documento' })
  async createVersion(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: CreateVersionDto,
  ) {
    return this.documentsService.createVersion(ctx, documentId, dto);
  }

  @Post('documents/:documentId/versions/:versionId/restore')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Restaura o documento para uma versão anterior' })
  async restoreVersion(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    return this.documentsService.restoreVersion(ctx, documentId, versionId);
  }

  @Post('documents/:documentId/attachments')
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Anexa um arquivo (imagem/PDF) ao documento' })
  async attachFile(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: AttachFileDto,
  ) {
    return this.documentsService.attachFile(ctx, documentId, dto.fileId);
  }

  @Delete('documents/:documentId/attachments/:fileId')
  @HttpCode(HttpStatus.OK)
  @RequireProjectRole(ProjectRole.EDITOR)
  @ApiOperation({ summary: 'Remove um anexo do documento' })
  async detachFile(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.documentsService.detachFile(ctx, documentId, fileId);
  }

  @Get('documents/:documentId/backlinks')
  @ApiOperation({ summary: 'Lista quem referencia este documento ([[wiki-links]])' })
  async getBacklinks(
    @CurrentWorldContext() ctx: WorldAccessContext,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return this.documentsService.getBacklinks(ctx, documentId);
  }
}
