import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProjectRole } from '@prisma/client';
import { IsEmail, IsEnum, IsInt, IsOptional, Max, MaxLength, Min } from 'class-validator';

export class CreateInviteDto {
  @ApiPropertyOptional({
    example: 'colaborador@5mundos.com',
    description: 'Se omitido, gera um link de convite genérico',
  })
  @IsOptional()
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(255)
  email?: string;

  @ApiProperty({
    enum: [ProjectRole.ADMIN, ProjectRole.EDITOR, ProjectRole.VIEWER, ProjectRole.PLAYER],
    example: ProjectRole.EDITOR,
  })
  @IsEnum(ProjectRole)
  role: ProjectRole;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxUses?: number;

  @ApiPropertyOptional({ example: 72, default: 72, description: 'Validade em horas (1..720)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  expiresInHours?: number;
}
