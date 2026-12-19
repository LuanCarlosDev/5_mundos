import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'mestre@5mundos.local' })
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'Mestre@123456' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;
}
