import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EntityType, RelationshipType, Visibility } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateRelationshipDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetEntityId: string;

  @ApiProperty({ enum: RelationshipType, example: RelationshipType.PARENT })
  @IsEnum(RelationshipType)
  relationshipType: RelationshipType;

  @ApiPropertyOptional({ example: 'Pai adotivo' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customLabel?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isBidirectional?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  startYear?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  endYear?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional({ enum: Visibility, default: Visibility.TEAM })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;
}

export class QueryGraphDto {
  @ApiPropertyOptional({ default: 2, minimum: 1, maximum: 3, description: 'Profundidade do grafo (1..3)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  depth?: number = 2;

  @ApiPropertyOptional({
    default: false,
    description: 'Se true, restringe a relações familiares (PARENT, CHILD, SPOUSE, SIBLING) para árvore genealógica',
  })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  familyOnly?: boolean = false;
}

export class SchemaFieldDefinitionDto {
  @ApiProperty({ example: 'race' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  key: string;

  @ApiProperty({ example: 'Raça' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label: string;

  @ApiProperty({ example: 'string', enum: ['string', 'number', 'boolean', 'select', 'text'] })
  @IsString()
  type: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];
}

export class UpsertEntitySchemaDto {
  @ApiProperty({ enum: EntityType })
  @IsEnum(EntityType)
  entityType: EntityType;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customTypeName?: string | null;

  @ApiProperty({ type: [SchemaFieldDefinitionDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SchemaFieldDefinitionDto)
  fieldsSchema: SchemaFieldDefinitionDto[];
}
