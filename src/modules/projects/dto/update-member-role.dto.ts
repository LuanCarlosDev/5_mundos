import { ApiProperty } from '@nestjs/swagger';
import { ProjectRole } from '@prisma/client';
import { IsEnum } from 'class-validator';

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: ProjectRole, example: ProjectRole.EDITOR })
  @IsEnum(ProjectRole)
  role: ProjectRole;
}
