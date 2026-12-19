import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RealtimeGateway } from './realtime.gateway';
import { YjsCollabService } from './yjs-collab.service';

@Global()
@Module({
  imports: [AuthModule],
  providers: [RealtimeGateway, YjsCollabService],
  exports: [RealtimeGateway, YjsCollabService],
})
export class RealtimeModule {}
