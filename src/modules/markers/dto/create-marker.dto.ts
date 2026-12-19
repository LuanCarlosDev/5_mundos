import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MarkerKind, Visibility } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MarkerLinkInputDto } from './marker-link.dto';

export class GeometryPointDto {
  @ApiProperty({ example: 42.5, minimum: 0, maximum: 100 })
  @IsNumber()
  @Min(0)
  @Max(100)
  x: number;

  @ApiProperty({ example: 68.2, minimum: 0, maximum: 100 })
  @IsNumber()
  @Min(0)
  @Max(100)
  y: number;
}

export class CreateMarkerDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  layerId?: string | null;

  @ApiPropertyOptional({ enum: MarkerKind, default: MarkerKind.PIN })
  @IsOptional()
  @IsEnum(MarkerKind)
  kind?: MarkerKind;

  @ApiProperty({ example: 'Cidadela de Val-Karoth' })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  label: string;

  @ApiPropertyOptional({ example: 'Fortaleza construída sobre a cratera do vulcão.' })
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  description?: string;

  @ApiProperty({ example: 52.4, minimum: 0, maximum: 100, description: 'Coordenada X em % (0..100)' })
  @IsNumber()
  @Min(0)
  @Max(100)
  x: number;

  @ApiProperty({ example: 31.8, minimum: 0, maximum: 100, description: 'Coordenada Y em % (0..100)' })
  @IsNumber()
  @Min(0)
  @Max(100)
  y: number;

  @ApiPropertyOptional({
    type: [GeometryPointDto],
    description: 'Pontos para POLYGON (>=3) ou POLYLINE (>=2)',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GeometryPointDto)
  geometry?: GeometryPointDto[];

  @ApiPropertyOptional({ example: 'castle' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  icon?: string;

  @ApiPropertyOptional({ example: '#EF4444' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  color?: string;

  @ApiPropertyOptional({ example: 2, minimum: 0.5, maximum: 20 })
  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(20)
  strokeWidth?: number;

  @ApiPropertyOptional({ example: 0.35, minimum: 0, maximum: 1 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  fillOpacity?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10)
  minZoom?: number;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10)
  maxZoom?: number;

  @ApiPropertyOptional({ enum: Visibility, default: Visibility.TEAM })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;

  @ApiPropertyOptional({ type: [MarkerLinkInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MarkerLinkInputDto)
  links?: MarkerLinkInputDto[];
}
