import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { EnvConfig } from '../../config/env.schema';

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: nodemailer.Transporter;
  private readonly from: string;
  private readonly appUrl: string;
  private readonly isDev: boolean;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    const host = this.configService.get('SMTP_HOST', { infer: true });
    const port = this.configService.get('SMTP_PORT', { infer: true });
    const secure = this.configService.get('SMTP_SECURE', { infer: true });
    const user = this.configService.get('SMTP_USER', { infer: true });
    const pass = this.configService.get('SMTP_PASS', { infer: true });
    this.from = this.configService.get('MAIL_FROM', { infer: true });
    this.appUrl = this.configService.get('APP_URL', { infer: true });
    this.isDev = this.configService.get('NODE_ENV', { infer: true }) !== 'production';

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      ...(user ? { auth: { user, pass } } : {}),
    });
  }

  async send(options: SendMailOptions): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: options.to,
        subject: options.subject,
        html: options.html,
        text: options.text,
      });
    } catch (err) {
      if (this.isDev) {
        this.logger.warn(
          `SMTP indisponível em dev. E-mail registrado em log -> Para: ${options.to} | Assunto: ${options.subject} | Texto: ${options.text}`,
        );
        return;
      }
      this.logger.error(
        `Falha ao enviar e-mail para ${options.to}: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
  }

  async sendEmailVerification(email: string, name: string, token: string): Promise<void> {
    const verifyUrl = `${this.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    await this.send({
      to: email,
      subject: 'Verifique seu e-mail — 5 Mundos',
      text: `Olá ${name}, confirme seu e-mail acessando: ${verifyUrl}`,
      html: `<p>Olá <strong>${name}</strong>,</p><p>Confirme seu e-mail clicando no link abaixo (válido por 24 horas):</p><p><a href="${verifyUrl}">${verifyUrl}</a></p>`,
    });
  }

  async sendPasswordReset(email: string, name: string, token: string): Promise<void> {
    const resetUrl = `${this.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await this.send({
      to: email,
      subject: 'Recuperação de senha — 5 Mundos',
      text: `Olá ${name}, redefina sua senha acessando: ${resetUrl} (válido por 1 hora).`,
      html: `<p>Olá <strong>${name}</strong>,</p><p>Recebemos uma solicitação para redefinir sua senha. Use o link abaixo (válido por 1 hora):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
    });
  }

  async sendProjectInvite(
    email: string,
    projectName: string,
    inviterName: string,
    token: string,
  ): Promise<void> {
    const inviteUrl = `${this.appUrl}/invites/accept?token=${encodeURIComponent(token)}`;
    await this.send({
      to: email,
      subject: `Convite para o universo "${projectName}" — 5 Mundos`,
      text: `${inviterName} convidou você para colaborar no projeto "${projectName}". Acesse: ${inviteUrl}`,
      html: `<p><strong>${inviterName}</strong> convidou você para colaborar no projeto <strong>${projectName}</strong>.</p><p><a href="${inviteUrl}">Aceitar convite</a></p>`,
    });
  }
}
