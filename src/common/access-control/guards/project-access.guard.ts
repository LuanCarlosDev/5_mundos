import { BadRequestException, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ProjectRole } from '@prisma/client';
import { AuthenticatedRequest } from '../../decorators/current-user.decorator';
import { AccessControlService } from '../access-control.service';
import { REQUIRE_PROJECT_ROLE_KEY, ScopedRequest } from '../decorators/access-control.decorators';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ProjectAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessControl: AccessControlService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest & ScopedRequest>();
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const projectId = params.projectId;

    if (!projectId || !UUID_REGEX.test(projectId)) {
      throw new BadRequestException('Parâmetro projectId inválido.');
    }

    const minRole = this.reflector.getAllAndOverride<ProjectRole | undefined>(
      REQUIRE_PROJECT_ROLE_KEY,
      [context.getHandler(), context.getClass()],
    );

    req.projectContext = await this.accessControl.requireProjectAccess(
      projectId,
      req.user.id,
      minRole,
    );

    return true;
  }
}
