import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({ description: 'Token de recuperação enviado por e-mail' })
  @IsString()
  @MinLength(16)
  token: string;

  @ApiProperty({ example: 'NovaSenhaForte@456', minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'A nova senha deve ter pelo menos 8 caracteres.' })
  @MaxLength(128)
  newPassword: string;
}
