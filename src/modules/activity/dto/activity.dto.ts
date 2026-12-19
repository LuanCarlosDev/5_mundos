import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ContentTargetType } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsUUID } from 'class-validator';
import { CursorPaginationDto } from '../../../common/dto/cursor-pagination.dto';

export const RESTORABLE_TYPES = [
  'DOCUMENT',
  'FOLDER',
  'ENTITY',
  'TIMELINE_EVENT',
  'TIMELINE_ERA',
  'MAP',
  'MARKER',
] as const;

export type RestorableItemType = (typeof RESTORABLE_TYPES)[number];

export class QueryActivityDto extends CursorPaginationDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  worldId?: string;
}

export class RestoreTrashItemDto {
  @ApiProperty({ enum: RESTORABLE_TYPES })
  @IsIn(RESTORABLE_TYPES)
  itemType: RestorableItemType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId: string;
}

export class ToggleFavoriteOrRecentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  worldId: string;

  @ApiProperty({ enum: ContentTargetType })
  @IsEnum(ContentTargetType)
  targetType: ContentTargetType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetId: string;
}
