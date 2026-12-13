import { ClientsImportService } from './import/clients-import.service';
import { Module } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { ClientsController } from './clients.controller';

@Module({
  providers: [ClientsService, ClientsImportService],
  controllers: [ClientsController],
  exports: [ClientsService],
})
export class ClientsModule {}
