import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class AcceptInviteDto {
  @ApiProperty({ description: 'Token do convite recebido por e-mail ou link' })
  @IsString()
  @MinLength(16)
  token: string;
}
