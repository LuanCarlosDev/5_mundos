import { Module } from '@nestjs/common';
import { BacklinksService } from './backlinks.service';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';

@Module({
  controllers: [DocumentsController],
  providers: [BacklinksService, DocumentsService],
  exports: [BacklinksService, DocumentsService],
})
export class DocumentsModule {}
