import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { ProjectRole } from '@prisma/client';
import { FastifyRequest } from 'fastify';
import { ProjectAccessContext, WorldAccessContext } from '../access-control.types';

export const REQUIRE_PROJECT_ROLE_KEY = 'requireProjectRole';

export const RequireProjectRole = (role: ProjectRole) =>
  SetMetadata(REQUIRE_PROJECT_ROLE_KEY, role);

export interface ScopedRequest extends FastifyRequest {
  projectContext?: ProjectAccessContext;
  worldContext?: WorldAccessContext;
}

export const CurrentProjectContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ProjectAccessContext => {
    const req = ctx.switchToHttp().getRequest<ScopedRequest>();
    if (!req.projectContext) {
      throw new Error('ProjectAccessGuard não foi aplicado nesta rota.');
    }
    return req.projectContext;
  },
);

export const CurrentWorldContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): WorldAccessContext => {
    const req = ctx.switchToHttp().getRequest<ScopedRequest>();
    if (!req.worldContext) {
      throw new Error('WorldAccessGuard não foi aplicado nesta rota.');
    }
    return req.worldContext;
  },
);
