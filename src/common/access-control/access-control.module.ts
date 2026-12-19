import { Global, Module } from '@nestjs/common';
import { AccessControlService } from './access-control.service';
import { ProjectAccessGuard } from './guards/project-access.guard';
import { WorldAccessGuard } from './guards/world-access.guard';

@Global()
@Module({
  providers: [AccessControlService, ProjectAccessGuard, WorldAccessGuard],
  exports: [AccessControlService, ProjectAccessGuard, WorldAccessGuard],
})
export class AccessControlModule {}
