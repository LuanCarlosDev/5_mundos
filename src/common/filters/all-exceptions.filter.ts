import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FastifyReply, FastifyRequest } from 'fastify';

interface ErrorPayload {
  statusCode: number;
  error: string;
  message: string | string[];
  code?: string;
  currentVersion?: number;
  currentState?: unknown;
  timestamp: string;
  path: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] = 'Ocorreu um erro interno inesperado.';
    let code: string | undefined;
    let currentVersion: number | undefined;
    let currentState: unknown;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
        error = HttpStatus[statusCode] ?? 'Error';
      } else if (typeof response === 'object' && response !== null) {
        const resObj = response as Record<string, unknown>;
        message = (resObj.message as string | string[]) ?? exception.message;
        error = (resObj.error as string) ?? HttpStatus[statusCode] ?? 'Error';
        code = resObj.code as string | undefined;
        if (typeof resObj.currentVersion === 'number') {
          currentVersion = resObj.currentVersion;
        }
        if (resObj.currentState !== undefined) {
          currentState = resObj.currentState;
        }
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      code = exception.code;
      switch (exception.code) {
        case 'P2002':
          statusCode = HttpStatus.CONFLICT;
          error = 'Conflict';
          message = 'Já existe um registro com os mesmos dados únicos.';
          break;
        case 'P2003':
          statusCode = HttpStatus.BAD_REQUEST;
          error = 'Bad Request';
          message = 'Referência a um registro inexistente.';
          break;
        case 'P2025':
          statusCode = HttpStatus.NOT_FOUND;
          error = 'Not Found';
          message = 'Registro não encontrado.';
          break;
        default:
          statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
          error = 'Database Error';
          message = 'Erro ao processar operação no banco de dados.';
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
    }

    const payload: ErrorPayload = {
      statusCode,
      error,
      message,
      ...(code ? { code } : {}),
      ...(currentVersion !== undefined ? { currentVersion } : {}),
      ...(currentState !== undefined ? { currentState } : {}),
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    void reply.status(statusCode).send(payload);
  }
}
