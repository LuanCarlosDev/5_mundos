import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { FileCategory } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

const USER_PROFILE_SELECT = {
  id: true,
  email: true,
  name: true,
  cursorColor: true,
  avatarFileId: true,
  emailVerifiedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: USER_PROFILE_SELECT,
    });

    if (!user) {
      throw new NotFoundException('Usuário não encontrado.');
    }

    return user;
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    if (dto.avatarFileId !== undefined && dto.avatarFileId !== null) {
      const file = await this.prisma.file.findFirst({
        where: {
          id: dto.avatarFileId,
          uploadedById: userId,
          category: FileCategory.AVATAR,
          deletedAt: null,
        },
        select: { id: true },
      });

      if (!file) {
        throw new BadRequestException(
          'Arquivo de avatar não encontrado ou não pertence ao usuário.',
        );
      }
    }

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.cursorColor !== undefined ? { cursorColor: dto.cursorColor } : {}),
        ...(dto.avatarFileId !== undefined ? { avatarFileId: dto.avatarFileId } : {}),
      },
      select: USER_PROFILE_SELECT,
    });
  }

  async softDeleteMe(userId: string): Promise<{ message: string }> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { deletedAt: now },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    return { message: 'Conta desativada com sucesso.' };
  }
}
