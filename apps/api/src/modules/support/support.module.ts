import { Module } from '@nestjs/common';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { SupportController } from './support.controller';
import { SupportNotifierService } from './support-notifier.service';
import { SupportService } from './support.service';

@Module({
  imports: [NotificationsModule],
  controllers: [SupportController],
  providers: [SupportService, SupportNotifierService],
})
export class SupportModule {}
