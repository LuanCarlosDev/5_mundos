import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Elara, a Arquivista' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: '#10B981', description: 'Cor hex do cursor colaborativo' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, { message: 'cursorColor deve ser uma cor hex válida (#RRGGBB).' })
  cursorColor?: string;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'UUID de um arquivo de avatar já enviado ou null para remover',
  })
  @IsOptional()
  @IsUUID()
  avatarFileId?: string | null;
}
