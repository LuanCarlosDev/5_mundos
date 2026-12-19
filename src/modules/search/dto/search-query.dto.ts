import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EntityType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, Min, MinLength } from 'class-validator';

export class GlobalSearchQueryDto {
  @ApiProperty({ example: 'dragão', minLength: 1 })
  @IsString()
  @MinLength(1)
  q: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Restringir busca a um mundo específico' })
  @IsOptional()
  @IsUUID()
  worldId?: string;

  @ApiPropertyOptional({
    example: 'DOCUMENT,ENTITY,TIMELINE_EVENT,MAP,MARKER',
    description: 'Tipos separados por vírgula',
  })
  @IsOptional()
  @IsString()
  types?: string;

  @ApiPropertyOptional({ enum: EntityType })
  @IsOptional()
  @IsEnum(EntityType)
  entityType?: EntityType;

  @ApiPropertyOptional({ example: 'dragões' })
  @IsOptional()
  @IsString()
  tag?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;
}
