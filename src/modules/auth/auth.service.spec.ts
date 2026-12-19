import { ConflictException, HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hashPassword } from '../../common/utils/hash.util';
import { EnvConfig } from '../../config/env.schema';
import { MailService } from '../../infra/mail/mail.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    refreshToken: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    verificationToken: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let jwtService: JwtService;
  let mailService: {
    sendEmailVerification: jest.Mock;
    sendPasswordReset: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      verificationToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn(async (arg: unknown) => {
        if (typeof arg === 'function') {
          return (arg as (tx: typeof prisma) => Promise<unknown>)(prisma);
        }
        return Promise.all(arg as Promise<unknown>[]);
      }),
    };

    jwtService = new JwtService();
    mailService = {
      sendEmailVerification: jest.fn().mockResolvedValue(undefined),
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    };

    const configMap: Record<string, string> = {
      JWT_ACCESS_SECRET: 'test-access-secret-minimum-32-characters-long',
      JWT_ACCESS_EXPIRES_IN: '15m',
      JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-characters-long',
      JWT_REFRESH_EXPIRES_IN: '7d',
    };
    const configService = {
      get: jest.fn((key: keyof EnvConfig) => configMap[key]),
    } as unknown as ConfigService<EnvConfig, true>;

    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService,
      configService,
      mailService as unknown as MailService,
    );
  });

  it('deve impedir cadastro com e-mail duplicado', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });

    await expect(
      service.register({
        email: 'duplicado@5mundos.com',
        password: 'Password@123',
        name: 'Teste',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('deve cadastrar usuário, enviar verificação e retornar par de tokens', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'user-1',
      email: 'elara@5mundos.com',
      name: 'Elara',
      cursorColor: '#6366F1',
      emailVerifiedAt: null,
    });
    prisma.verificationToken.create.mockResolvedValue({ id: 'vt-1' });
    prisma.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

    const res = await service.register({
      email: 'Elara@5mundos.com',
      password: 'Password@123',
      name: 'Elara',
    });

    expect(res.user.email).toBe('elara@5mundos.com');
    expect(res.accessToken).toBeTruthy();
    expect(res.refreshToken).toBeTruthy();
    expect(res.expiresInSeconds).toBe(900);
    expect(mailService.sendEmailVerification).toHaveBeenCalledTimes(1);
  });

  it('deve bloquear login quando conta estiver em lockout por brute force', async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-1',
      email: 'elara@5mundos.com',
      passwordHash: await hashPassword('SenhaCorreta@123'),
      failedLoginAttempts: 0,
      lockedUntil: new Date(Date.now() + 10 * 60 * 1000),
    });

    await expect(
      service.login({ email: 'elara@5mundos.com', password: 'SenhaCorreta@123' }),
    ).rejects.toThrow(HttpException);

    try {
      await service.login({ email: 'elara@5mundos.com', password: 'SenhaCorreta@123' });
    } catch (err) {
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }
  });

  it('deve detectar reuso de refresh token e revogar toda a família', async () => {
    const token = await jwtService.signAsync(
      { sub: 'user-1', email: 'elara@5mundos.com', type: 'refresh', jti: 'jti-1' },
      { secret: 'test-refresh-secret-minimum-32-characters-long', expiresIn: 3600 },
    );

    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-old',
      familyId: 'fam-1',
      revokedAt: new Date(Date.now() - 1000),
      replacedByTokenId: 'rt-next',
      expiresAt: new Date(Date.now() + 3600_000),
      user: {
        id: 'user-1',
        email: 'elara@5mundos.com',
        name: 'Elara',
        cursorColor: '#6366F1',
        emailVerifiedAt: new Date(),
        deletedAt: null,
      },
    });

    await expect(service.refresh(token)).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('deve rotacionar refresh token válido com sucesso', async () => {
    const token = await jwtService.signAsync(
      { sub: 'user-1', email: 'elara@5mundos.com', type: 'refresh', jti: 'jti-valid' },
      { secret: 'test-refresh-secret-minimum-32-characters-long', expiresIn: 3600 },
    );

    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-current',
      familyId: 'fam-2',
      revokedAt: null,
      replacedByTokenId: null,
      expiresAt: new Date(Date.now() + 3600_000),
      user: {
        id: 'user-1',
        email: 'elara@5mundos.com',
        name: 'Elara',
        cursorColor: '#6366F1',
        emailVerifiedAt: new Date(),
        deletedAt: null,
      },
    });
    prisma.refreshToken.create.mockResolvedValue({ id: 'rt-new' });
    prisma.refreshToken.update.mockResolvedValue({ id: 'rt-current' });

    const res = await service.refresh(token);
    expect(res.accessToken).toBeTruthy();
    expect(res.refreshToken).not.toBe(token);
    expect(prisma.refreshToken.update).toHaveBeenCalledWith({
      where: { id: 'rt-current' },
      data: {
        revokedAt: expect.any(Date),
        replacedByTokenId: 'rt-new',
      },
    });
  });
});
