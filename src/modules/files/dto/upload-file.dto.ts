import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FileCategory } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

export class UploadFileQueryDto {
  @ApiProperty({ enum: FileCategory, example: FileCategory.MAP_IMAGE })
  @IsEnum(FileCategory)
  category: FileCategory;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  worldId?: string;
}
