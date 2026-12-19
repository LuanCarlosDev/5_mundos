import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TimelineEventType, TimelineLinkType, Visibility } from '@prisma/client';
import { Type } from 'class-transformer';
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
  ValidateNested,
} from 'class-validator';

export class EventParticipantInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  entityId: string;

  @ApiPropertyOptional({ example: 'Comandante' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  roleLabel?: string;
}

export class EventLocationInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  mapId: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  markerId?: string | null;
}

export class LinkEventDto {
  @ApiProperty({ format: 'uuid', description: 'Evento destino (do mesmo mundo ou do mundo Universo)' })
  @IsUUID()
  targetEventId: string;

  @ApiPropertyOptional({ enum: TimelineLinkType, default: TimelineLinkType.COSMIC_LINK })
  @IsOptional()
  @IsEnum(TimelineLinkType)
  linkType?: TimelineLinkType;
}

export class CreateEventDto {
  @ApiProperty({ example: 'A Queda de Val-Karoth' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ example: 'A capital antiga foi destruída após o eclipse cósmico.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  summary?: string;

  @ApiPropertyOptional({ type: Object, description: 'Conteúdo rico em JSON TipTap/ProseMirror' })
  @IsOptional()
  @IsObject()
  description?: Record<string, unknown>;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  eraId?: string | null;

  @ApiPropertyOptional({ enum: TimelineEventType, default: TimelineEventType.CUSTOM })
  @IsOptional()
  @IsEnum(TimelineEventType)
  eventType?: TimelineEventType;

  @ApiPropertyOptional({ minimum: 1, maximum: 5, default: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  importance?: number;

  @ApiProperty({ example: -412, description: 'Ano de início relativo ao ano zero (pode ser negativo)' })
  @IsInt()
  startYear: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 36, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36)
  startMonth?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  startDay?: number | null;

  @ApiPropertyOptional({ example: -410, nullable: true })
  @IsOptional()
  @IsInt()
  endYear?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 36, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36)
  endMonth?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  endDay?: number | null;

  @ApiPropertyOptional({ example: 'guerra-norte', default: 'main', description: 'Trilha/camada para eventos paralelos' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  track?: string;

  @ApiPropertyOptional({ type: [String], example: ['dragões', 'cataclismo'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: Visibility, default: Visibility.TEAM })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;

  @ApiPropertyOptional({ type: [EventParticipantInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventParticipantInputDto)
  participants?: EventParticipantInputDto[];

  @ApiPropertyOptional({ type: [EventLocationInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventLocationInputDto)
  locations?: EventLocationInputDto[];
}
