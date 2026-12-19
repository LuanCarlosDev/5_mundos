import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FastifyReply, FastifyRequest } from 'fastify';
import { extname } from 'path';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { StorageService } from '../../infra/storage/storage.service';
import { UploadFileQueryDto } from './dto/upload-file.dto';
import { FilesService } from './files.service';

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
};

@ApiTags('Files')
@ApiBearerAuth('JWT-auth')
@Controller('files')
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly storageService: StorageService,
  ) {}

  @Public()
  @Get('raw/:key')
  @ApiOperation({
    summary: 'Serve arquivos do storage local em modo de desenvolvimento (STORAGE_ENABLED=false)',
  })
  async serveLocalRaw(@Param('key') encodedKey: string, @Res() reply: FastifyReply) {
    if (this.storageService.isS3Enabled()) {
      throw new NotFoundException('Rota disponível apenas quando STORAGE_ENABLED=false.');
    }

    const storageKey = decodeURIComponent(encodedKey);
    try {
      const buffer = await this.storageService.getBuffer(storageKey);
      const mime = EXT_TO_MIME[extname(storageKey).toLowerCase()] ?? 'application/octet-stream';
      void reply
        .header('Content-Type', mime)
        .header('Cache-Control', 'private, max-age=300')
        .header('Cross-Origin-Resource-Policy', 'cross-origin')
        .send(buffer);
    } catch {
      throw new NotFoundException('Arquivo não encontrado no storage local.');
    }
  }

  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Faz upload validado de imagem ou PDF (avatar, capa, mapa, anexo)' })
  async upload(
    @CurrentUser() user: AuthUser,
    @Query() query: UploadFileQueryDto,
    @Req() req: FastifyRequest,
  ) {
    const filePart = await req.file();
    if (!filePart) {
      throw new BadRequestException('Envie um arquivo no campo multipart.');
    }

    const buffer = await filePart.toBuffer();

    return this.filesService.upload({
      userId: user.id,
      buffer,
      originalName: filePart.filename,
      category: query.category,
      projectId: query.projectId,
      worldId: query.worldId,
    });
  }

  @Get(':fileId')
  @ApiOperation({ summary: 'Retorna metadados e URL pré-assinada de download do arquivo' })
  async getFile(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.getFileMetadata(fileId, user.id);
  }

  @Delete(':fileId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Move o arquivo para a lixeira (soft delete)' })
  async remove(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.filesService.softDelete(fileId, user.id);
  }
}
