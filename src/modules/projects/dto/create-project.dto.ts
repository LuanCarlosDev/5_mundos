import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateProjectDto {
  @ApiProperty({ example: 'Crônicas dos Cinco Mundos' })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ example: 'Universo de fantasia medieval com 4000 anos de história.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    example: 'O Cosmos',
    description: 'Nome inicial do mundo Universo (opcional)',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  universeName?: string;

  @ApiPropertyOptional({
    example: ['Aethelgard', 'Khaz-Vorr', 'Sylvaria', 'Thalassor', 'Umbrael'],
    description: 'Nomes iniciais dos 5 planetas (se informado, deve conter exatamente 5 nomes)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(5, { message: 'planetNames deve conter exatamente 5 nomes de planetas.' })
  @ArrayMaxSize(5, { message: 'planetNames deve conter exatamente 5 nomes de planetas.' })
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(120, { each: true })
  planetNames?: string[];
}
