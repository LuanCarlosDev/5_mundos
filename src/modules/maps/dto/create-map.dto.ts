import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Visibility } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateMapDto {
  @ApiProperty({ example: 'Continente de Aethelgard' })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ example: 'Mapa político do continente central na Terceira Era.' })
  @IsOptional()
  @IsString()
  @MaxLength(3000)
  description?: string;

  @ApiProperty({ format: 'uuid', description: 'UUID do arquivo MAP_IMAGE já enviado em /files/upload' })
  @IsUUID()
  imageFileId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Marcador pai em outro mapa (hierarquia continente -> reino -> cidade)',
  })
  @IsOptional()
  @IsUUID()
  parentMarkerId?: string | null;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 6 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  minZoom?: number;

  @ApiPropertyOptional({ default: 4, minimum: 0, maximum: 6 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  maxZoom?: number;

  @ApiPropertyOptional({ default: 1, minimum: 0, maximum: 6 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  defaultZoom?: number;

  @ApiPropertyOptional({ enum: Visibility, default: Visibility.TEAM })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;
}
