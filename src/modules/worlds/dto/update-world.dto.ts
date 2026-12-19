import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateWorldDto {
  @ApiProperty({ example: 1, description: 'Versão atual do mundo para controle otimista' })
  @IsInt()
  @Min(1)
  version: number;

  @ApiPropertyOptional({ example: 'Aethelgard' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  coverFileId?: string | null;

  @ApiPropertyOptional({
    type: Object,
    description: 'Calendário customizado validado por schema Zod (yearZeroLabel, suffixes, months)',
  })
  @IsOptional()
  @IsObject()
  calendarConfig?: Record<string, unknown>;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}
