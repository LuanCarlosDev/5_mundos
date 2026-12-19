import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { VerificationTokenType } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuthUser, JwtPayload } from '../../common/interfaces/auth-user.interface';
import { parseDurationToMs, parseDurationToSeconds } from '../../common/utils/duration.util';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../../common/utils/hash.util';
import { EnvConfig } from '../../config/env.schema';
import { MailService } from '../../infra/mail/mail.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';

export interface SessionMeta {
  ipAddress?: string;
  userAgent?: string;
}

export interface AuthResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutos
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1 hora

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly mailService: MailService,
  ) {}

  async register(dto: RegisterDto, meta: SessionMeta = {}): Promise<AuthResponse> {
    const email = dto.email.trim().toLowerCase();

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Já existe uma conta cadastrada com este e-mail.');
    }

    const passwordHash = await hashPassword(dto.password);

    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name.trim(),
        passwordHash,
        cursorColor: dto.cursorColor ?? '#6366F1',
      },
      select: {
        id: true,
        email: true,
        name: true,
        cursorColor: true,
        emailVerifiedAt: true,
      },
    });

    await this.createAndSendVerificationToken(user.id, user.email, user.name);

    return this.issueTokenPair(user, randomUUID(), meta);
  }

  async login(dto: LoginDto, meta: SessionMeta = {}): Promise<AuthResponse> {
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
    });

    if (!user) {
      throw new UnauthorizedException('E-mail ou senha inválidos.');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const remainingMinutes = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / 60000,
      );
      throw new HttpException(
        `Conta temporariamente bloqueada por excesso de tentativas. Tente novamente em ${remainingMinutes} minuto(s).`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const passwordValid = await verifyPassword(user.passwordHash, dto.password);
    if (!passwordValid) {
      const attempts = user.failedLoginAttempts + 1;
      const shouldLock = attempts >= MAX_FAILED_LOGIN_ATTEMPTS;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : attempts,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCK_DURATION_MS) : null,
        },
      });

      throw new UnauthorizedException('E-mail ou senha inválidos.');
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil !== null) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
    }

    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      cursorColor: user.cursorColor,
      emailVerifiedAt: user.emailVerifiedAt,
    };

    return this.issueTokenPair(authUser, randomUUID(), meta);
  }

  async refresh(rawRefreshToken: string, meta: SessionMeta = {}): Promise<AuthResponse> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(rawRefreshToken, {
        secret: this.configService.get('JWT_REFRESH_SECRET', { infer: true }),
      });
    } catch {
      throw new UnauthorizedException('Refresh token inválido ou expirado.');
    }

    if (payload.type !== 'refresh' || !payload.sub) {
      throw new UnauthorizedException('Tipo de token inválido.');
    }

    const tokenHash = sha256Hex(rawRefreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            cursorColor: true,
            emailVerifiedAt: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!stored || stored.user.deletedAt) {
      throw new UnauthorizedException('Sessão não encontrada.');
    }

    // Detecção de reuso de refresh token rotacionado -> revoga toda a família
    if (stored.revokedAt !== null || stored.replacedByTokenId !== null) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException(
        'Reuso de refresh token detectado. Todas as sessões desta família foram revogadas.',
      );
    }

    if (stored.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh token expirado.');
    }

    const authUser: AuthUser = {
      id: stored.user.id,
      email: stored.user.email,
      name: stored.user.name,
      cursorColor: stored.user.cursorColor,
      emailVerifiedAt: stored.user.emailVerifiedAt,
    };

    return this.rotateTokenPair(authUser, stored.id, stored.familyId, meta);
  }

  async logout(rawRefreshToken: string): Promise<{ message: string }> {
    const tokenHash = sha256Hex(rawRefreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (stored && !stored.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return { message: 'Logout realizado com sucesso.' };
  }

  async logoutAll(userId: string): Promise<{ message: string }> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return { message: 'Todas as sessões foram encerradas.' };
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<{ message: string }> {
    const tokenHash = sha256Hex(dto.token);
    const record = await this.prisma.verificationToken.findUnique({
      where: { tokenHash },
    });

    if (
      !record ||
      record.type !== VerificationTokenType.EMAIL_VERIFY ||
      record.usedAt !== null ||
      record.expiresAt <= new Date()
    ) {
      throw new BadRequestException('Token de verificação inválido ou expirado.');
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.verificationToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { emailVerifiedAt: now },
      }),
    ]);

    return { message: 'E-mail verificado com sucesso.' };
  }

  async resendVerificationEmail(userId: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, name: true, emailVerifiedAt: true },
    });

    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado.');
    }
    if (user.emailVerifiedAt) {
      return { message: 'E-mail já está verificado.' };
    }

    await this.createAndSendVerificationToken(user.id, user.email, user.name);
    return { message: 'Novo e-mail de verificação enviado.' };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true, email: true, name: true },
    });

    if (user) {
      const rawToken = generateOpaqueToken(32);
      await this.prisma.verificationToken.create({
        data: {
          userId: user.id,
          type: VerificationTokenType.PASSWORD_RESET,
          tokenHash: sha256Hex(rawToken),
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        },
      });
      await this.mailService.sendPasswordReset(user.email, user.name, rawToken);
    }

    // Resposta genérica para impedir enumeração de contas
    return {
      message:
        'Se o e-mail estiver cadastrado, enviaremos instruções para redefinição de senha.',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const tokenHash = sha256Hex(dto.token);
    const record = await this.prisma.verificationToken.findUnique({
      where: { tokenHash },
    });

    if (
      !record ||
      record.type !== VerificationTokenType.PASSWORD_RESET ||
      record.usedAt !== null ||
      record.expiresAt <= new Date()
    ) {
      throw new BadRequestException('Token de recuperação inválido ou expirado.');
    }

    const newPasswordHash = await hashPassword(dto.newPassword);
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.verificationToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: {
          passwordHash: newPasswordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    return { message: 'Senha redefinida com sucesso. Faça login novamente.' };
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<{ message: string }> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
    });

    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado.');
    }

    const valid = await verifyPassword(user.passwordHash, dto.currentPassword);
    if (!valid) {
      throw new UnauthorizedException('Senha atual incorreta.');
    }

    const newPasswordHash = await hashPassword(dto.newPassword);
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: newPasswordHash },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    return { message: 'Senha alterada com sucesso. Todas as sessões anteriores foram encerradas.' };
  }

  private async createAndSendVerificationToken(
    userId: string,
    email: string,
    name: string,
  ): Promise<void> {
    const rawToken = generateOpaqueToken(32);
    await this.prisma.verificationToken.create({
      data: {
        userId,
        type: VerificationTokenType.EMAIL_VERIFY,
        tokenHash: sha256Hex(rawToken),
        expiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS),
      },
    });
    await this.mailService.sendEmailVerification(email, name, rawToken);
  }

  private async signTokens(user: AuthUser): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresInSeconds: number;
    refreshExpiresAt: Date;
  }> {
    const accessSecret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
    const accessExpiresInStr = this.configService.get('JWT_ACCESS_EXPIRES_IN', { infer: true });
    const refreshSecret = this.configService.get('JWT_REFRESH_SECRET', { infer: true });
    const refreshExpiresInStr = this.configService.get('JWT_REFRESH_EXPIRES_IN', { infer: true });

    const accessExpiresInSeconds = parseDurationToSeconds(accessExpiresInStr);
    const refreshExpiresInSeconds = parseDurationToSeconds(refreshExpiresInStr);
    const refreshExpiresAt = new Date(Date.now() + parseDurationToMs(refreshExpiresInStr));

    const accessPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      type: 'access',
    };

    const refreshPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      type: 'refresh',
      jti: randomUUID(),
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: accessSecret,
        expiresIn: accessExpiresInSeconds,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: refreshSecret,
        expiresIn: refreshExpiresInSeconds,
      }),
    ]);

    return {
      accessToken,
      refreshToken,
      expiresInSeconds: accessExpiresInSeconds,
      refreshExpiresAt,
    };
  }

  private async issueTokenPair(
    user: AuthUser,
    familyId: string,
    meta: SessionMeta,
  ): Promise<AuthResponse> {
    const { accessToken, refreshToken, expiresInSeconds, refreshExpiresAt } =
      await this.signTokens(user);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(refreshToken),
        familyId,
        expiresAt: refreshExpiresAt,
        ipAddress: meta.ipAddress?.slice(0, 45),
        userAgent: meta.userAgent?.slice(0, 512),
      },
    });

    return { user, accessToken, refreshToken, expiresInSeconds };
  }

  private async rotateTokenPair(
    user: AuthUser,
    previousTokenId: string,
    familyId: string,
    meta: SessionMeta,
  ): Promise<AuthResponse> {
    const { accessToken, refreshToken, expiresInSeconds, refreshExpiresAt } =
      await this.signTokens(user);

    await this.prisma.$transaction(async (tx) => {
      const nextToken = await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: sha256Hex(refreshToken),
          familyId,
          expiresAt: refreshExpiresAt,
          ipAddress: meta.ipAddress?.slice(0, 45),
          userAgent: meta.userAgent?.slice(0, 512),
        },
      });

      await tx.refreshToken.update({
        where: { id: previousTokenId },
        data: {
          revokedAt: new Date(),
          replacedByTokenId: nextToken.id,
        },
      });
    });

    return { user, accessToken, refreshToken, expiresInSeconds };
  }
}
