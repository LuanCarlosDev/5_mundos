import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FastifyRequest } from 'fastify';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { UploadFileQueryDto } from './dto/upload-file.dto';
import { FilesService } from './files.service';

@ApiTags('Files')
@ApiBearerAuth('JWT-auth')
@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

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
