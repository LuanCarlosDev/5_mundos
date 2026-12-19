import { BadRequestException, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ProjectRole } from '@prisma/client';
import { AuthenticatedRequest } from '../../decorators/current-user.decorator';
import { AccessControlService } from '../access-control.service';
import { REQUIRE_PROJECT_ROLE_KEY, ScopedRequest } from '../decorators/access-control.decorators';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class WorldAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessControl: AccessControlService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest & ScopedRequest>();
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const projectId = params.projectId;
    const worldId = params.worldId;

    if (!projectId || !UUID_REGEX.test(projectId)) {
      throw new BadRequestException('Parâmetro projectId inválido.');
    }
    if (!worldId || !UUID_REGEX.test(worldId)) {
      throw new BadRequestException('Parâmetro worldId inválido.');
    }

    const minRole = this.reflector.getAllAndOverride<ProjectRole | undefined>(
      REQUIRE_PROJECT_ROLE_KEY,
      [context.getHandler(), context.getClass()],
    );

    const worldContext = await this.accessControl.requireWorldAccess(
      projectId,
      worldId,
      req.user.id,
      minRole,
    );

    req.projectContext = worldContext;
    req.worldContext = worldContext;
    return true;
  }
}
