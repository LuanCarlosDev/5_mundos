import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EntityType, Visibility } from '@prisma/client';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CursorPaginationDto } from '../../../common/dto/cursor-pagination.dto';

export class CreateEntityDto {
  @ApiProperty({ enum: EntityType, example: EntityType.CHARACTER })
  @IsEnum(EntityType)
  entityType: EntityType;

  @ApiPropertyOptional({ example: 'Ordem Arcana', description: 'Nome do tipo quando entityType = CUSTOM' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customTypeName?: string;

  @ApiProperty({ example: 'Tharion, o Quebra-Coroas' })
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name: string;

  @ApiPropertyOptional({ type: [String], example: ['O Dragão Cinzento'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  aliases?: string[];

  @ApiPropertyOptional({ type: [String], example: ['Lorde do Norte', 'Guardião da Chama'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  titles?: string[];

  @ApiPropertyOptional({ example: 'Último herdeiro da Casa Draken na Terceira Era.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  summary?: string;

  @ApiPropertyOptional({ type: Object, description: 'Descrição rica em JSON TipTap' })
  @IsOptional()
  @IsObject()
  description?: Record<string, unknown>;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  imageFileId?: string | null;

  @ApiPropertyOptional({ example: 120, nullable: true, description: 'Ano de nascimento/fundação (pode ser negativo)' })
  @IsOptional()
  @IsInt()
  birthYear?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 36, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36)
  birthMonth?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  birthDay?: number | null;

  @ApiPropertyOptional({ example: 198, nullable: true, description: 'Ano de morte/queda' })
  @IsOptional()
  @IsInt()
  deathYear?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 36, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36)
  deathMonth?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  deathDay?: number | null;

  @ApiPropertyOptional({
    type: Object,
    example: { race: 'Elfo', age: 78, house: 'Casa Draken', alignment: 'Neutro' },
    description: 'Atributos customizáveis em JSONB',
  })
  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [String], example: ['nobreza', 'dragões'] })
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

export class UpdateEntityDto {
  @ApiProperty({ example: 1, description: 'Versão atual para controle otimista' })
  @IsInt()
  @Min(1)
  version: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customTypeName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  name?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  aliases?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  titles?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  summary?: string | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  @IsOptional()
  @IsObject()
  description?: Record<string, unknown> | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  imageFileId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  birthYear?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36)
  birthMonth?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  birthDay?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  deathYear?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36)
  deathMonth?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  deathDay?: number | null;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;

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
}

export class QueryEntitiesDto extends CursorPaginationDto {
  @ApiPropertyOptional({ enum: EntityType })
  @IsOptional()
  @IsEnum(EntityType)
  entityType?: EntityType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customTypeName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  tag?: string;

  @ApiPropertyOptional({ description: 'Filtro rápido por nome' })
  @IsOptional()
  @IsString()
  search?: string;
}
