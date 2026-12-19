import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MarkerKind, MarkerTargetType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class QueryMarkersDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  layerId?: string;

  @ApiPropertyOptional({ enum: MarkerKind })
  @IsOptional()
  @IsEnum(MarkerKind)
  kind?: MarkerKind;

  @ApiPropertyOptional({ description: 'Nível de zoom atual para filtrar por minZoom/maxZoom' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(10)
  zoom?: number;
}

export class ReverseLookupQueryDto {
  @ApiProperty({
    enum: [
      MarkerTargetType.DOCUMENT,
      MarkerTargetType.ENTITY,
      MarkerTargetType.TIMELINE_EVENT,
      MarkerTargetType.MAP,
    ],
  })
  @IsEnum(MarkerTargetType)
  targetType: MarkerTargetType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetId: string;
}
