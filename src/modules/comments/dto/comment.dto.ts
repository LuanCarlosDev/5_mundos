import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ContentTargetType, Visibility } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateCommentDto {
  @ApiProperty({ enum: ContentTargetType })
  @IsEnum(ContentTargetType)
  targetType: ContentTargetType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetId: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  parentCommentId?: string | null;

  @ApiProperty({ example: 'Revisar a data da guerra com @mestre@5mundos.local' })
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content: string;

  @ApiPropertyOptional({ type: [String], description: 'UUIDs de usuários mencionados' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  mentionedUserIds?: string[];

  @ApiPropertyOptional({ enum: Visibility, default: Visibility.TEAM })
  @IsOptional()
  @IsEnum(Visibility)
  visibility?: Visibility;
}

export class UpdateCommentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  resolved?: boolean;
}

export class QueryCommentsDto {
  @ApiProperty({ enum: ContentTargetType })
  @IsEnum(ContentTargetType)
  targetType: ContentTargetType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetId: string;
}
