import { ApiPropertyOptional } from '@nestjs/swagger';
import { TimelineEventType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { CursorPaginationDto } from '../../../common/dto/cursor-pagination.dto';

export class QueryEventsDto extends CursorPaginationDto {
  @ApiPropertyOptional({ example: -1000, description: 'Ano inicial do intervalo de consulta' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  fromYear?: number;

  @ApiPropertyOptional({ example: 500, description: 'Ano final do intervalo de consulta' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  toYear?: number;

  @ApiPropertyOptional({ enum: TimelineEventType })
  @IsOptional()
  @IsEnum(TimelineEventType)
  eventType?: TimelineEventType;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  eraId?: string;

  @ApiPropertyOptional({ example: 'dragões' })
  @IsOptional()
  @IsString()
  tag?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Filtrar por personagem/casa/facção participante' })
  @IsOptional()
  @IsUUID()
  entityId?: string;

  @ApiPropertyOptional({ example: 'main' })
  @IsOptional()
  @IsString()
  track?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  minImportance?: number;

  @ApiPropertyOptional({
    default: false,
    description: 'Quando true em um planeta, retorna também eventos do mundo Universo no mesmo intervalo',
  })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeUniverseEvents?: boolean;
}
