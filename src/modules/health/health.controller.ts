import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { HealthCheckResult, HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verifica a saúde da API e serviços conectados (DB, Redis, Storage)' })
  @ApiResponse({ status: 200, description: 'Status de saúde dos serviços.' })
  async check(): Promise<HealthCheckResult> {
    return this.healthService.check();
  }
}
