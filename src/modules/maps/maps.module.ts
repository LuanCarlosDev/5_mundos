import { Module } from '@nestjs/common';
import { MapTilesService } from './map-tiles.service';
import { MapsController } from './maps.controller';
import { MapsService } from './maps.service';

@Module({
  controllers: [MapsController],
  providers: [MapsService, MapTilesService],
  exports: [MapsService, MapTilesService],
})
export class MapsModule {}
