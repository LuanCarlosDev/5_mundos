import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DocumentCategory, DocumentStatus, Visibility } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CursorPaginationDto } from '../../../common/dto/cursor-pagination.dto';

export class CreateDocumentDto {
  @ApiProperty({ example: 'A Forja das Cinco Coroas' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  folderId?: string | null;

  @ApiPropertyOptional({ enum: DocumentCategory, default: DocumentCategory.LORE })
  @IsOptional()
  @IsEnum(DocumentCategory)
  category?: DocumentCategory;

  @ApiPropertyOptional({ enum: DocumentStatus, default: DocumentStatus.DRAFT })
  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @ApiPropertyOptional({ type: Object, description: 'Conteúdo TipTap/ProseMirror JSON' })
  @IsOptional()
  @IsObject()
  content?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [String], example: ['anões', 'artefatos'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: Visibility, default: Visibility.TEAM })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;
}

export class UpdateDocumentDto {
  @ApiProperty({ example: 1, description: 'Versão atual para controle otimista de metadados' })
  @IsInt()
  @Min(1)
  version: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  folderId?: string | null;

  @ApiPropertyOptional({ enum: DocumentCategory })
  @IsOptional()
  @IsEnum(DocumentCategory)
  category?: DocumentCategory;

  @ApiPropertyOptional({ enum: DocumentStatus })
  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  content?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: Visibility })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;

  @ApiPropertyOptional({
    default: false,
    description: 'Se true, registra um snapshot no histórico de versões ao salvar',
  })
  @IsOptional()
  @IsBoolean()
  createVersionSnapshot?: boolean;

  @ApiPropertyOptional({ example: 'Revisão do capítulo sobre os anões' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  versionSummary?: string;
}

export class QueryDocumentsDto extends CursorPaginationDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'UUID da pasta ou "root" para sem pasta' })
  @IsOptional()
  @IsString()
  folderId?: string;

  @ApiPropertyOptional({ enum: DocumentCategory })
  @IsOptional()
  @IsEnum(DocumentCategory)
  category?: DocumentCategory;

  @ApiPropertyOptional({ enum: DocumentStatus })
  @IsOptional()
  @IsEnum(DocumentStatus)
  status?: DocumentStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  tag?: string;
}

export class CreateVersionDto {
  @ApiPropertyOptional({ example: 'Checkpoint antes da sessão 12' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  summary?: string;
}

export class AttachFileDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  fileId: string;
}
