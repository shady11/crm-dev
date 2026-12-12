import { Module } from '@nestjs/common';
import { UnitsService } from './units.service';
import { UnitsImportService } from './units-import.service';
import { UnitsController } from './units.controller';
import { UnitPriceRequestsService } from './unit-price-requests.service';
import { UnitsRepricingService } from './units-repricing.service';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { FileStorageModule } from '@/modules/documents/storage/file-storage.module';
import { UnitLayoutsService } from './layouts/unit-layouts.service';
import { UnitLayoutsController } from './layouts/unit-layouts.controller';

@Module({
  imports: [NotificationsModule, RbacModule, FileStorageModule],
  providers: [
    UnitsService,
    UnitsImportService,
    UnitPriceRequestsService,
    UnitsRepricingService,
    UnitLayoutsService,
  ],
  controllers: [UnitsController, UnitLayoutsController],
})
export class UnitsModule {}
