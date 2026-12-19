import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Visibility } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateEraDto {
  @ApiProperty({ example: 'Era dos Dragões Antigos' })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ example: 'Período anterior à fundação dos reinos humanos.' })
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  description?: string;

  @ApiProperty({ example: -2500, description: 'Ano inicial (suporta anos negativos)' })
  @IsInt()
  startYear: number;

  @ApiPropertyOptional({ example: -1000, nullable: true })
  @IsOptional()
  @IsInt()
  endYear?: number | null;

  @ApiPropertyOptional({ example: '#D97706' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  color?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional({ enum: Visibility, default: Visibility.TEAM })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;
}
