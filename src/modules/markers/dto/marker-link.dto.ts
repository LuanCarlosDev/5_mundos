import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MarkerTargetType } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';

export class MarkerLinkInputDto {
  @ApiProperty({ enum: MarkerTargetType, example: MarkerTargetType.ENTITY })
  @IsEnum(MarkerTargetType)
  targetType: MarkerTargetType;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Obrigatório para DOCUMENT, ENTITY, TIMELINE_EVENT e MAP; nulo para FREE_TEXT',
  })
  @IsOptional()
  @IsUUID()
  targetId?: string | null;

  @ApiPropertyOptional({
    example: 'Ruínas antigas onde o dragão adormeceu.',
    description: 'Obrigatório quando targetType = FREE_TEXT',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  freeText?: string | null;

  @ApiPropertyOptional({ example: 'Capital do Reino' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  label?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}
